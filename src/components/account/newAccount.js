import { createContext, useContext } from 'react'

// Set while the Account page of the New UI is open. Sections that are used by
// both pages read it to draw themselves the new way; null is the old page.
//   onCount(kind, n)   a list of templates says how many there are
export const NewAccount = createContext(null)
export const useNewAccount = () => useContext(NewAccount)
