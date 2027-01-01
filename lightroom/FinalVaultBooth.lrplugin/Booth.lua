-- FinalVault Booth, for Tools, Booth screen, Pick photos.
--
-- Saves a small, corrected JPEG of each new photo to one folder, does it
-- again when the photo is adjusted, and sets the Pick flag or a green label
-- when the booth page asks for it. It never changes, moves or deletes the
-- photographer's own files, and only marks photos it has sent itself.
--
-- Pictures/FinalVault Booth/
--   photos/       the copies: <photo id>-<version>.jpg, and Lightroom's own
--                 previews (<photo id>-q<number>.jpg) until the copy is there
--   rendering/    copies being made
--   marks/        small text files written by the booth page
--   index.json    what was sent
--   status.json   written about every second while running
--   memory.txt    the same as index.json, to go on after Lightroom was closed
--   before.txt    photos that were in the catalog before the first start

local LrApplication = import 'LrApplication'
local LrDate = import 'LrDate'
local LrDialogs = import 'LrDialogs'
local LrExportSession = import 'LrExportSession'
local LrFileUtils = import 'LrFileUtils'
local LrPathUtils = import 'LrPathUtils'
local LrTasks = import 'LrTasks'

local TICK = 0.7          -- seconds between checks
local SETTLE = 0.8        -- wait this long after the last adjustment
local QUIET = 5           -- no adjustments for this long: time for the waiting copies
local LONG_EDGE = 2048
local TOGETHER = 2        -- copies made at the same time when new photos are waiting
local QUICK_EDGE = 1600
local LOOK_FOR = 25       -- keep looking for a newer preview for this long
local GOOD_EDGE = 1000    -- smaller previews are only used while there is nothing else
local TRUST_AFTER = 5     -- no new preview of a changed photo by then: make the copy
local QUICK_AT_ONCE = 3   -- previews asked for at the same time
local COCOA_TO_UNIX = 978307200

local M = {}
local S = { run = 0, on = false, order = {}, byId = {}, old = {}, queue = {}, first = {}, searchMs = 0 }

local root = LrPathUtils.child(LrPathUtils.getStandardFilePath('pictures'), 'FinalVault Booth')
local function dir(name) return LrPathUtils.child(root, name) end
local function now() return LrDate.currentTime() end

-- An adjusted photo is shown with Lightroom's preview as soon as there is a new
-- one. Its copy waits then until picking is over and nobody is adjusting, so
-- the two don't slow each other down. Lightroom often hands out the preview
-- from before the change first, so without a new one the copy is made, and the
-- photo on the monitor always gets its copy right away.
local function onMonitor(id) return S.first[1] == id end
local function canWait(id)
  local p = S.byId[id]
  return p.version > 0 and not onMonitor(id) and (p.trusted or now() - p.asked < TRUST_AFTER)
end

local function quiet()
  if #S.first > 0 and now() - S.firstAt < 180 then return false end
  if now() - (S.touched or 0) < QUIET then return false end
  return true
end

-- ── Files ────────────────────────────────────────────────────────────────

local function quote(s)
  s = tostring(s or ''):gsub('[%c"\\]', function(c) return string.format('\\u%04x', c:byte()) end)
  return '"' .. s .. '"'
end

local function write(name, text)
  local f = io.open(dir(name), 'w')
  if f then f:write(text) f:close() end
end

local function writeStatus()
  local waiting = {}
  for _, id in ipairs(S.queue) do
    local p = S.byId[id]
    if not p.trusted then waiting[#waiting + 1] = quote(id) end
  end
  write('status.json', string.format('{"on":%s,"time":%.3f,"run":%d,"searchMs":%d,"seq":%d,"plugin":"1.0","quickProblem":%s,"waiting":[%s]}',
    tostring(S.on), now() + COCOA_TO_UNIX, S.stamp or 0, S.searchMs, S.seq or 0, S.quickProblem and quote(S.quickProblem) or 'null', table.concat(waiting, ',')))
end

-- A short form of the develop settings, enough to see that they changed.
local function short(text)
  local n = 5381
  for i = 1, #text do n = (n * 33 + text:byte(i)) % 4294967296 end
  return string.format('%.0f', n)
end

local function lookOf(p)
  if p.shortFor ~= p.look then p.shortFor, p.short = p.look, short(p.look) end
  return p.short
end

local function writeIndex()
  S.seq = (S.seq or 0) + 1
  local rows = {}
  for _, id in ipairs(S.order) do
    local p = S.byId[id]
    rows[#rows + 1] = string.format(
      '{"id":%s,"name":%s,"file":%s,"version":%d,"found":%.3f,"done":%.3f,"seconds":%.2f,"render":%.2f,"together":%d,"quick":%s,"quickSeconds":%.2f,"flag":%s,"green":%s,"error":%s}',
      quote(id), quote(p.name), quote(p.show), p.version, p.found + COCOA_TO_UNIX, (p.done or 0) + COCOA_TO_UNIX,
      p.seconds or 0, p.render or 0, p.together or 0, tostring(p.isQuick or false), p.quickSeconds or 0, tostring(p.flag or false), tostring(p.green or false), p.error and quote(p.error) or 'null')
  end
  write('index.json', '{"seq":' .. S.seq .. ',"photos":[' .. table.concat(rows, ',') .. ']}')
  rows = { string.format('run\t%d\t%d', S.stamp, S.seq) }
  for _, id in ipairs(S.order) do
    local p = S.byId[id]
    rows[#rows + 1] = table.concat({ 'photo', id, p.show, p.version, string.format('%.3f', p.found), string.format('%.3f', p.done or 0),
      p.look and lookOf(p) or '-', p.isQuick and 1 or 0, p.flag and 1 or 0, p.green and 1 or 0 }, '\t')
  end
  write('memory.txt', table.concat(rows, '\n') .. '\n')
end

local function fields(line)
  local out = {}
  for part in (line .. '\t'):gmatch('(.-)\t') do out[#out + 1] = part end
  return out
end

local function lines(name)
  local out, f = {}, io.open(dir(name), 'r')
  if not f then return out end
  for line in f:lines() do out[#out + 1] = line end
  f:close()
  return out
end

-- What is there from before Lightroom was closed, if it is from the last day.
local function memory()
  local all = lines('memory.txt')
  local head = fields(all[1] or '')
  local stamp = tonumber(head[2])
  if head[1] ~= 'run' or not stamp or #all < 2 or now() + COCOA_TO_UNIX - stamp > 86400 then return nil end
  local m = { stamp = stamp, seq = tonumber(head[3]) or 0, photos = {} }
  for i = 2, #all do m.photos[#m.photos + 1] = fields(all[i]) end
  return m
end

-- Only the copies this plug-in made, inside its own folders.
local function emptyFolder(name)
  for path in LrFileUtils.files(dir(name)) do LrFileUtils.delete(path) end
end

local function prepareFolders(keep)
  for _, name in ipairs({ 'photos', 'rendering', 'marks' }) do
    LrFileUtils.createAllDirectories(dir(name))
    if not (keep and name == 'photos') then emptyFolder(name) end
  end
end

-- ── Photos ───────────────────────────────────────────────────────────────

-- The develop settings as one text, to tell an adjustment from a new flag.
local function flatten(value, out)
  if type(value) ~= 'table' then out[#out + 1] = tostring(value) return end
  local keys = {}
  for k in pairs(value) do keys[#keys + 1] = k end
  table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
  for _, k in ipairs(keys) do
    out[#out + 1] = tostring(k)
    flatten(value[k], out)
  end
end

local function look(photo)
  local out = {}
  flatten(photo:getDevelopSettings(), out)
  return table.concat(out, '|')
end

local function enqueue(id)
  for _, other in ipairs(S.queue) do if other == id then return end end
  S.queue[#S.queue + 1] = id
end

-- A new or adjusted photo: Lightroom's own preview first, then the copy.
local function ask(id)
  local p = S.byId[id]
  p.asked, p.quick, p.tries, p.quickNext, p.trusted, p.data = now(), 'wanted', 0, nil, false, nil
  enqueue(id)
end

local function add(photo, id)
  if S.byId[id] then return false end
  S.order[#S.order + 1] = id
  S.byId[id] = {
    photo = photo, name = photo:getFormattedMetadata('fileName'), show = '', version = 0,
    found = now(), edit = photo:getRawMetadata('lastEditTime'),
  }
  ask(id)
  return true
end

local function recent()
  return LrApplication.activeCatalog():findPhotos {
    searchDesc = { criteria = 'captureTime', operation = 'inLast', value = 24, value_units = 'hours' },
    sort = 'captureTime', ascending = true,
  }
end

local function findNew()
  local t = now()
  local photos = recent()
  local fields = LrApplication.activeCatalog():batchGetRawMetadata(photos, { 'uuid', 'isVideo', 'isVirtualCopy' })
  for _, photo in ipairs(photos) do
    local f = fields[photo]
    if f and f.uuid and not S.old[f.uuid] and not f.isVideo and not f.isVirtualCopy then add(photo, f.uuid) end
  end
  S.searchMs = math.floor((now() - t) * 1000)
end

local function findAdjusted()
  local photos = {}
  for _, id in ipairs(S.order) do photos[#photos + 1] = S.byId[id].photo end
  if #photos == 0 then return end
  local fields = LrApplication.activeCatalog():batchGetRawMetadata(photos, { 'lastEditTime' })
  for _, id in ipairs(S.order) do
    local p = S.byId[id]
    local edit = fields[p.photo] and fields[p.photo].lastEditTime
    if edit ~= p.edit then
      p.edit, p.touched, S.touched = edit, now(), now()
    elseif p.touched and p.version > 0 and now() - p.touched >= SETTLE then
      p.touched = nil
      local l = look(p.photo)
      if l ~= p.look then
        p.look = l -- so that undoing a change counts as one too
        ask(id)
      end
    end
  end
end

-- Lightroom keeps the name of the photo and only changes the ending.
local function stem(name) return LrPathUtils.removeExtension(name):lower() end

-- What to do next: photos on the monitor, then photos without a copy, then
-- adjusted ones. Two photos with the same name never go together, because
-- their copies could not be told apart. The photo on the monitor goes alone:
-- a group is only done when its last photo is. Adjusted ones go alone too, so
-- a new photo never waits for more than one of them.
local function nextBatch()
  local rank = {}
  for i, id in ipairs(S.first) do rank[id] = rank[id] or i end
  local function class(id) return rank[id] and 0 or S.byId[id].version == 0 and 1 or 2 end
  local line = {}
  local all = quiet()
  for i, id in ipairs(S.queue) do
    if all or not canWait(id) then line[#line + 1] = { id = id, class = class(id), rank = rank[id] or i } end
  end
  table.sort(line, function(x, y) if x.class ~= y.class then return x.class < y.class end return x.rank < y.rank end)
  local batch, names, taken = {}, {}, {}
  for _, one in ipairs(line) do
    local p = S.byId[one.id]
    if #batch == TOGETHER or (#batch == 1 and one.class == 2) or (#batch == 1 and rank[batch[1]] == 1) or one.class ~= line[1].class or (#batch > 0 and p.alone) then break end
    if not names[stem(p.name)] then
      names[stem(p.name)] = true
      taken[one.id] = true
      batch[#batch + 1] = one.id
    end
    if p.alone then break end
  end
  local rest = {}
  for _, id in ipairs(S.queue) do if not taken[id] then rest[#rest + 1] = id end end
  S.queue = rest
  return batch
end

local function save(id, made, started, count)
  local p = S.byId[id]
  local before = p.show
  local file = string.format('%s-%d.jpg', id, p.version + 1)
  local moved, why = LrFileUtils.move(made, LrPathUtils.child(dir('photos'), file))
  if not moved then error('The copy could not be saved: ' .. tostring(why), 0) end
  p.version, p.show, p.done, p.error, p.alone = p.version + 1, file, now(), nil, nil
  p.isQuick, p.quick, p.request, p.data = false, nil, nil, nil
  p.seconds, p.render, p.together = p.done - p.asked, (p.done - started) / count, count
  return before
end

local function export(ids)
  local photos, started = {}, now()
  for i, id in ipairs(ids) do
    local p = S.byId[id]
    p.look = look(p.photo)
    photos[i] = p.photo
  end
  S.renders = (S.renders or 0) + 1
  -- A folder of its own for each round, so the copies are easy to find.
  local out = LrPathUtils.child(dir('rendering'), string.format('%d-%d', S.stamp, S.renders))
  LrFileUtils.createAllDirectories(out)
  local session = LrExportSession {
    photosToExport = photos,
    exportSettings = {
      LR_exportServiceProvider = 'com.adobe.ag.export.file',
      LR_export_destinationType = 'specificFolder',
      LR_export_destinationPathPrefix = out,
      LR_export_useSubfolder = false,
      LR_collisionHandling = 'overwrite',
      LR_reimportExportedPhoto = false,
      LR_format = 'JPEG',
      LR_jpeg_quality = 0.8,
      LR_jpeg_useLimitSize = false,
      LR_export_colorSpace = 'sRGB',
      LR_size_doConstrain = true,
      LR_size_doNotEnlarge = true,
      LR_size_resizeType = 'longEdge',
      LR_size_maxWidth = LONG_EDGE,
      LR_size_maxHeight = LONG_EDGE,
      LR_size_units = 'pixels',
      LR_size_resolution = 144,
      LR_size_resolutionUnits = 'inch',
      LR_outputSharpeningOn = false,
      LR_useWatermark = false,
      LR_minimizeEmbeddedMetadata = false,
      LR_metadata_keywordOptions = 'flat',
      LR_removeLocationMetadata = true,
    },
  }
  session:doExportOnCurrentTask()
  local made, only = {}, nil
  for path in LrFileUtils.files(out) do
    if LrPathUtils.extension(path):lower():find('^jpe?g$') then
      made[stem(LrPathUtils.leafName(path))] = path
      only = path
    end
  end
  local old = {}
  for _, id in ipairs(ids) do
    local p = S.byId[id]
    local path = #ids == 1 and only or made[stem(p.name)]
    if path then
      old[#old + 1] = save(id, path, started, #ids)
    elseif #ids > 1 then -- not found in the group: once more by itself
      p.alone = true
      enqueue(id)
    else
      p.error = 'Lightroom did not make a copy of ' .. p.name
    end
  end
  writeIndex()
  for _, file in ipairs(old) do
    if file ~= '' then LrFileUtils.delete(LrPathUtils.child(dir('photos'), file)) end
  end
  for path in LrFileUtils.files(out) do LrFileUtils.delete(path) end
  LrFileUtils.delete(out)
end

-- ── Lightroom's own previews ─────────────────────────────────────────────

-- Lightroom makes these for its own screen anyway. They can be there before
-- the copy, but the first answer may be missing, small, or from before the
-- last adjustment. So it is asked again until the copy is there or some time
-- has passed, and every new picture replaces the one before.

-- The long side of a JPEG in pixels, from its header.
local function longEdge(data)
  local at = 3
  while at + 8 < #data and at < 300000 do
    local a, b, h, l = data:byte(at, at + 3)
    if a ~= 255 then return 0 end
    if b >= 192 and b <= 207 and b ~= 196 and b ~= 200 and b ~= 204 then
      local y1, y2, x1, x2 = data:byte(at + 5, at + 8)
      return math.max(y1 * 256 + y2, x1 * 256 + x2)
    end
    at = at + 2 + h * 256 + l
  end
  return 0
end

local function keep(id, p)
  local data = p.data
  p.data = nil
  if data == p.last then return end
  p.last = data
  local edge = longEdge(data)
  -- Never a blurry picture in place of a sharp one.
  if edge < GOOD_EDGE and (p.version > 0 or (p.edge or 0) > edge) then return end
  S.quicks = (S.quicks or 0) + 1
  local file, before = string.format('%s-q%d.jpg', id, S.quicks), p.show
  local f = io.open(LrPathUtils.child(dir('photos'), file), 'wb')
  if not f then return end
  f:write(data)
  f:close()
  p.edge = edge
  p.show, p.isQuick, p.quickSeconds, p.quickRound = file, true, p.quickHere - p.asked, p.asked
  p.trusted = edge >= GOOD_EDGE
  writeIndex()
  writeStatus() -- the page looks here to see that there is something new
  if before ~= '' then LrFileUtils.delete(LrPathUtils.child(dir('photos'), before)) end
end

local function quickLoop(run)
  local told = 0
  while S.on and S.run == run do
    local ok, why = LrTasks.pcall(function()
      local busy, wanted = 0, {}
      local rank = {}
      for i, id in ipairs(S.first) do rank[id] = rank[id] or i end
      for i, id in ipairs(S.order) do
        local p = S.byId[id]
        if p.data then keep(id, p) end
        if p.quick then
          if now() - p.asked > LOOK_FOR then p.quick, p.request = nil, nil
          elseif p.quick == 'asked' then
            -- Kept for a moment after an answer: Lightroom may send a better one.
            if now() - p.quickAsked > (p.answered and 0.8 or 6) then
              p.tries = p.tries + 1
              p.quick, p.request, p.quickNext = 'wanted', nil, now() + math.min(2, 0.2 * p.tries)
            elseif not p.answered then busy = busy + 1 end
          elseif not p.quickNext or now() >= p.quickNext then wanted[#wanted + 1] = { p = p, rank = rank[id] or 1000 + i } end
        end
      end
      table.sort(wanted, function(a, b) return a.rank < b.rank end)
      for i = 1, math.min(#wanted, QUICK_AT_ONCE - busy) do
        local p = wanted[i].p
        local round = p.asked
        p.quick, p.quickAsked, p.answered = 'asked', now(), false
        -- The request has to be kept, or Lightroom drops it. It can answer twice.
        p.request = p.photo:requestJpegThumbnail(QUICK_EDGE, QUICK_EDGE, function(data)
          if p.asked ~= round or not p.quick then return end
          p.answered = true
          if data and #data > 1000 then p.data, p.quickHere = data, now() end
        end)
      end
    end)
    if not ok then S.quickProblem = tostring(why) end
    if now() - told >= 1 then -- the other loop is quiet while copies are made
      writeStatus()
      told = now()
    end
    LrTasks.sleep(0.1)
  end
end

-- ── Marks from the test page ─────────────────────────────────────────────

-- One line for each photo: "flag <id>", "unflag <id>", "green <id>", or
-- "first <id>" for the photos on the monitor, which come first. "first -" means
-- that picking is over. "again <id>": try a copy that failed once more.
-- "stale <id>": its new preview still looks like the old one.
local function applyMarks()
  local files = {}
  for path in LrFileUtils.files(dir('marks')) do
    if path:sub(-4) == '.txt' then files[#files + 1] = path end
  end
  if #files == 0 then return end
  table.sort(files)
  local todo = {}
  for _, path in ipairs(files) do
    local first = {}
    local f = io.open(path, 'r')
    if f then
      for line in f:lines() do
        local mark, id = line:match('^(%a+)%s+(%S+)')
        if mark == 'first' then first[#first + 1] = id
        elseif mark == 'stale' and S.byId[id or ''] then S.byId[id].trusted = false
        elseif mark == 'again' and S.byId[id or ''] then
          S.byId[id].error = nil
          ask(id)
          writeIndex()
        elseif S.byId[id or ''] and (mark == 'flag' or mark == 'unflag' or mark == 'green') then todo[#todo + 1] = { mark, S.byId[id] } end
      end
      f:close()
    end
    if first[1] == '-' then S.first = {} elseif #first > 0 then S.first, S.firstAt = first, now() end
  end
  if #todo > 0 then
    local result = LrApplication.activeCatalog():withWriteAccessDo('FinalVault booth picks', function()
      for _, t in ipairs(todo) do
        if t[1] == 'green' then t[2].photo:setRawMetadata('colorNameForLabel', 'green')
        else t[2].photo:setRawMetadata('pickStatus', t[1] == 'flag' and 1 or 0) end
      end
    end, { timeout = 5 })
    if result ~= 'executed' then return end -- Lightroom was busy: the files stay for the next check
    for _, t in ipairs(todo) do
      if t[1] == 'green' then t[2].green = true else t[2].flag = t[1] == 'flag' end
    end
    writeIndex()
  end
  for _, path in ipairs(files) do LrFileUtils.delete(path) end
end

-- ── Running ──────────────────────────────────────────────────────────────

local function loop(run)
  local lastSearch = 0
  while S.on and S.run == run do
    local ok, why = LrTasks.pcall(function()
      applyMarks()
      if now() - lastSearch >= 1.4 then
        findNew()
        lastSearch = now()
      end
      findAdjusted()
    end)
    S.problem = not ok and tostring(why) or nil
    writeStatus()
    local ids = nextBatch()
    if #ids > 0 then
      local made, reason = LrTasks.pcall(function() export(ids) end)
      if not made then
        for _, id in ipairs(ids) do
          if #ids > 1 then
            S.byId[id].alone = true
            enqueue(id)
          else
            S.byId[id].error = tostring(reason)
          end
        end
        writeIndex()
      end
      LrTasks.yield()
    else
      LrTasks.sleep(TICK)
    end
    if S.problem and S.problem ~= S.shown then
      S.shown = S.problem
      LrDialogs.message('FinalVault Booth had a problem', S.problem, 'warning')
    end
  end
  writeStatus()
end

-- Takes back the photos from before. One that was adjusted in the meantime, or
-- only had a preview, gets a new copy.
local function goOn(m)
  for _, r in ipairs(m.photos) do
    local id, file, version = r[2], r[3], tonumber(r[4]) or 0
    local photo = id and LrApplication.activeCatalog():findPhotoByUuid(id)
    if photo and r[1] == 'photo' then
      local there = file ~= '' and LrFileUtils.exists(LrPathUtils.child(dir('photos'), file))
      if not there then file, version = '', 0 end
      S.order[#S.order + 1] = id
      S.byId[id] = {
        photo = photo, name = photo:getFormattedMetadata('fileName'), show = file or '', version = version,
        found = tonumber(r[5]) or now(), done = tonumber(r[6]), edit = photo:getRawMetadata('lastEditTime'),
        isQuick = r[8] == '1', flag = r[9] == '1', green = r[10] == '1',
      }
      S.byId[id].look = look(photo)
      if not there or r[8] == '1' or short(S.byId[id].look) ~= r[7] then ask(id) end
    end
  end
  for _, id in ipairs(lines('before.txt')) do S.old[id] = true end
end

-- Everything already in the catalog is left alone. Runs inside a task.
local function begin(m)
  S.run = S.run + 1
  S.order, S.byId, S.old, S.queue, S.first, S.seq, S.shown, S.renders = {}, {}, {}, {}, {}, 0, nil, 0
  S.stamp = m and m.stamp or math.floor(now() + COCOA_TO_UNIX)
  prepareFolders(m)
  if m then
    S.seq = m.seq
    goOn(m)
  else
    local photos = recent()
    local raw = LrApplication.activeCatalog():batchGetRawMetadata(photos, { 'uuid' })
    local ids = {}
    for _, photo in ipairs(photos) do
      if raw[photo] then
        S.old[raw[photo].uuid] = true
        ids[#ids + 1] = raw[photo].uuid
      end
    end
    write('before.txt', table.concat(ids, '\n') .. '\n')
  end
  S.on = true
  writeIndex()
  writeStatus()
  local run = S.run
  LrTasks.startAsyncTask(function() loop(run) end)
  LrTasks.startAsyncTask(function() quickLoop(run) end)
end

local function guarded(work)
  LrTasks.startAsyncTask(function()
    local ok, why = LrTasks.pcall(work)
    if not ok then LrDialogs.message('FinalVault Booth could not do that', tostring(why), 'critical') end
  end)
end

-- true: go on, false: start over, nil: do nothing
local function askBefore(m)
  local n = #m.photos
  local answer = LrDialogs.confirm('Go on where you left off?',
    (n == 1 and 'There is 1 photo' or 'There are ' .. n .. ' photos') .. ' from before, with what people picked. Starting over removes the copies from the booth page. Your own photos are never touched.',
    'Go on', 'Cancel', 'Start over')
  if answer == 'ok' then return true elseif answer == 'other' then return false end
  return nil
end

-- Returns false when the photographer changed their mind.
local function open()
  local m = memory()
  if m then
    local on = askBefore(m)
    if on == nil then return false end
    if not on then m = nil end
  end
  begin(m)
  return true
end

function M.start()
  guarded(function()
    if S.on then
      LrDialogs.message('Already running', 'New photos are being sent to the booth page.', 'info')
      return
    end
    if open() then
      LrDialogs.messageWithDoNotShow {
        message = 'New photos now go to the booth page',
        info = 'In FinalVault, open Tools, Booth screen, Pick photos. The first time, it asks for this folder:\n' .. root,
        actionPrefKey = 'boothReady',
      }
    end
  end)
end

function M.stop()
  S.on = false
  LrDialogs.message('Stopped', 'No more photos are sent to the booth page. Start again to go on.', 'info')
end

function M.sendSelected()
  guarded(function()
    if not S.on and not open() then return end
    local photos = LrApplication.activeCatalog():getTargetPhotos()
    if #photos > 60 then
      LrDialogs.message('That is ' .. #photos .. ' photos', 'Select up to 60 at a time.', 'info')
      return
    end
    for _, photo in ipairs(photos) do
      if not photo:getRawMetadata('isVideo') and not photo:getRawMetadata('isVirtualCopy') then add(photo, photo:getRawMetadata('uuid')) end
    end
  end)
end

return M
