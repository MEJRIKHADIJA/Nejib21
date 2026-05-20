import { createContext, useContext, useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

const ProfileContext = createContext(null)

const KEYS = {
  role:      'arcenciel_role',
  userId:    'arcenciel_userId',
  userName:  'arcenciel_userName',
  niveauNom: 'arcenciel_niveauNom',
  roleLabel: 'arcenciel_roleLabel',
  roleVariant: 'arcenciel_roleVariant',
}

function getDirectionLabel(roleVariant) {
  return roleVariant === 'directrice' ? 'Directrice' : 'Présidente'
}

function inferDirectionVariant(roleLabel) {
  if (roleLabel === 'Administration') return 'directrice'
  return 'presidente'
}

export function ProfileProvider({ children }) {
  const navigate = useNavigate()
  const [isLoaded, setIsLoaded] = useState(false)
  const [profile, setProfile] = useState({
    role: null, userId: null, userName: null, niveauNom: null, roleLabel: null, roleVariant: null,
  })

  // Restore from localStorage on mount
  useEffect(() => {
    const role      = localStorage.getItem(KEYS.role)
    const userId    = localStorage.getItem(KEYS.userId)
    const userName  = localStorage.getItem(KEYS.userName)
    const niveauNom = localStorage.getItem(KEYS.niveauNom)
    const roleLabel = localStorage.getItem(KEYS.roleLabel)
    const roleVariant = localStorage.getItem(KEYS.roleVariant)

    if (role) {
      const resolvedVariant = role === 'DIRECTRICE'
        ? (roleVariant || inferDirectionVariant(roleLabel))
        : 'enseignante'

      setProfile({
        role,
        userId,
        userName,
        niveauNom,
        roleVariant: resolvedVariant,
        roleLabel: role === 'DIRECTRICE' ? getDirectionLabel(resolvedVariant) : null,
      })
    }
    setIsLoaded(true)
  }, [])

  const setEnseignante = (userId, userName, niveauNom) => {
    localStorage.setItem(KEYS.role,      'ENSEIGNANTE')
    localStorage.setItem(KEYS.userId,    userId)
    localStorage.setItem(KEYS.userName,  userName)
    localStorage.setItem(KEYS.niveauNom, niveauNom)
    localStorage.removeItem(KEYS.roleLabel)
    localStorage.setItem(KEYS.roleVariant, 'enseignante')
    setProfile({ role: 'ENSEIGNANTE', userId, userName, niveauNom, roleLabel: null, roleVariant: 'enseignante' })
    navigate('/dashboard/enseignante')
  }

  const setDirectionRole = (roleVariant) => {
    const roleLabel = getDirectionLabel(roleVariant)
    localStorage.setItem(KEYS.role, 'DIRECTRICE')
    localStorage.setItem(KEYS.roleLabel, roleLabel)
    localStorage.setItem(KEYS.roleVariant, roleVariant)
    localStorage.removeItem(KEYS.userId)
    localStorage.removeItem(KEYS.userName)
    localStorage.removeItem(KEYS.niveauNom)
    setProfile({
      role: 'DIRECTRICE',
      userId: null,
      userName: null,
      niveauNom: null,
      roleLabel,
      roleVariant,
    })
    navigate('/dashboard/directrice')
  }

  const setDirectrice = () => {
    setDirectionRole('presidente')
  }

  const setAdministration = () => {
    setDirectionRole('directrice')
  }

  const clearProfile = () => {
    Object.values(KEYS).forEach(k => localStorage.removeItem(k))
    setProfile({ role: null, userId: null, userName: null, niveauNom: null, roleLabel: null, roleVariant: null })
    navigate('/accueil')
  }

  return (
    <ProfileContext.Provider value={{
      profile, setEnseignante, setDirectrice, setAdministration, clearProfile, isLoaded,
    }}>
      {children}
    </ProfileContext.Provider>
  )
}

export function useProfile() {
  const ctx = useContext(ProfileContext)
  if (!ctx) throw new Error('useProfile must be used inside ProfileProvider')
  return ctx
}
