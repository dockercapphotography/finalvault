import { useNavigate } from 'react-router-dom'
import ProjectList from '../components/tools/ProjectList.jsx'
import * as store from '../components/ads/store.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'

// Tools -> Instagram ads: start a new one, or go on with one made earlier.
export default function AdList() {
  const navigate = useNavigate()
  useDocumentTitle('Instagram ads')
  return <ProjectList what="ad" title="Instagram ads" path="/tools/ads" store={store} onNew={() => navigate('/tools/ads/new')} />
}
