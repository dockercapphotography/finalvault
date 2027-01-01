import { useNavigate } from 'react-router-dom'
import ProjectList from '../components/tools/ProjectList.jsx'
import * as store from '../components/collage/store.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'

// Tools -> Collage: start a new one, or go on with one made earlier.
export default function CollageList() {
  const navigate = useNavigate()
  useDocumentTitle('Collage')
  return <ProjectList what="collage" title="Collage" path="/tools/collage" store={store} onNew={() => navigate(`/tools/collage/${crypto.randomUUID()}`, { state: { isNew: true } })} />
}
