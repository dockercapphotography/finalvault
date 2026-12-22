import Modal from '../ui/Modal.jsx'
import FolderCombobox, { FolderPickerSheet } from './FolderCombobox.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'

// v1.7.1: "Add to folder" for a selection of poses. On a computer a small
// dialog with the folder field and its list already showing; on a phone the
// same slide-up sheet every other picker uses. Picking (or creating) a
// folder closes it.
export default function FolderPickerDialog({ title = 'Add to folder', folders, excludeIds = [], onPick, onCreate, onClose }) {
  const isPhone = useMediaQuery('(max-width: 767px)')
  if (isPhone) {
    return <FolderPickerSheet title={title} folders={folders} excludeIds={excludeIds} onPick={onPick} onCreate={onCreate} onClose={onClose} closeOnPick />
  }
  return (
    <Modal title={title} onClose={onClose} size="sm">
      <div data-testid="folder-picker">
        <FolderCombobox folders={folders} excludeIds={excludeIds} onCreate={onCreate} alwaysOpen autoFocus maxHeight={280} hint={false}
          placeholder="Search, or type a new folder name…"
          onPick={async folder => { await onPick(folder); onClose() }} />
      </div>
    </Modal>
  )
}
