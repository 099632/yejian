import { create } from 'zustand'
import { loadPersonas, savePersonas, type UserPersona } from '../../services/personas.js'

const sortPersonas = (personas: UserPersona[]) =>
  [...personas].sort(
    (a, b) => Number(b.pinned === true) - Number(a.pinned === true) || b.createdAt - a.createdAt
  )

export const usePersonas = create<{ personas: UserPersona[] }>(() => ({
  personas: sortPersonas(loadPersonas()),
}))

export const setPersonas = (personas: UserPersona[]) => {
  const sorted = sortPersonas(personas)
  savePersonas(sorted)
  usePersonas.setState({ personas: sorted })
}
