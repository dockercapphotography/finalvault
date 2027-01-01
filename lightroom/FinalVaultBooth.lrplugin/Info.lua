return {
  LrSdkVersion = 11.0,
  LrSdkMinimumVersion = 6.0,
  LrToolkitIdentifier = 'app.finalvault.booth',
  LrPluginName = 'FinalVault Booth',
  LrPluginInfoUrl = 'https://final-vault.app',
  -- File > Plug-in Extras, so it is there in every module.
  LrExportMenuItems = {
    { title = 'Start sending new photos', file = 'Start.lua' },
    { title = 'Send the selected photos', file = 'SendSelected.lua' },
    { title = 'Stop', file = 'Stop.lua' },
  },
  VERSION = { major = 1, minor = 0, revision = 0 },
}
