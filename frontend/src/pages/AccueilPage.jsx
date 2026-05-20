import { useEffect, useMemo, useState } from 'react'
import { enseignantesApi } from '../api/client'
import { useProfile } from '../context/ProfileContext'

const PRESIDENTE_DEFAULT_EMAIL = 'khadyjamejri2003@gmail.com'

export default function AccueilPage() {
  const { setEnseignante, setDirectrice, setAdministration } = useProfile()

  const [enseignantes, setEnseignantes] = useState([])
  const [showList, setShowList] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [teacherCode, setTeacherCode] = useState('')
  const [teacherError, setTeacherError] = useState('')
  const [loading, setLoading] = useState(false)
  const [hovered, setHovered] = useState(null)
  const [showPresidenteAccess, setShowPresidenteAccess] = useState(false)
  const [presidenteEmail, setPresidenteEmail] = useState(PRESIDENTE_DEFAULT_EMAIL)
  const [presidentePassword, setPresidentePassword] = useState('')
  const [presidenteError, setPresidenteError] = useState('')
  const [presidenteLoading, setPresidenteLoading] = useState(false)
  const [presidenteResetLoading, setPresidenteResetLoading] = useState(false)
  const [presidenteResetNotice, setPresidenteResetNotice] = useState('')
  const [presidenteResetPreviewToken, setPresidenteResetPreviewToken] = useState('')
  const [showDirectionAccess, setShowDirectionAccess] = useState(false)
  const [directionCode, setDirectionCode] = useState('')
  const [directionError, setDirectionError] = useState('')
  const [accessDirectory, setAccessDirectory] = useState(null)
  const [directoryLoading, setDirectoryLoading] = useState(false)

  const presidenteResetPreviewLink = useMemo(() => {
    if (!presidenteResetPreviewToken) return ''
    return `${window.location.origin}/presidente/reinitialisation?token=${encodeURIComponent(presidenteResetPreviewToken)}`
  }, [presidenteResetPreviewToken])

  useEffect(() => {
    if (!showList) return

    let cancelled = false
    setLoading(true)
    enseignantesApi.getAll()
      .then(r => {
        if (cancelled) return
        setEnseignantes(r.data)
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [showList])

  async function loadAccessDirectory(forceRefresh = false) {
    if (directoryLoading) return accessDirectory
    if (accessDirectory && !forceRefresh) return accessDirectory

    setDirectoryLoading(true)
    try {
      const response = await enseignantesApi.getAccessDirectory()
      setAccessDirectory(response.data)
      return response.data
    } catch (error) {
      console.error(error)
      return null
    } finally {
      setDirectoryLoading(false)
    }
  }

  const resetTeacherAccess = () => {
    setShowList(false)
    setSelectedId('')
    setTeacherCode('')
    setTeacherError('')
  }

  const resetPresidenteAccess = () => {
    setShowPresidenteAccess(false)
    setPresidenteEmail(accessDirectory?.presidente?.email || PRESIDENTE_DEFAULT_EMAIL)
    setPresidentePassword('')
    setPresidenteError('')
    setPresidenteResetNotice('')
    setPresidenteResetPreviewToken('')
  }

  const resetDirectionAccess = () => {
    setShowDirectionAccess(false)
    setDirectionCode('')
    setDirectionError('')
  }

  const handleConfirm = () => {
    const found = enseignantes.find(e => e.id === selectedId)
    if (!found) return

    if ((teacherCode || '').trim() !== found.accessCode) {
      setTeacherError("Code d'accès incorrect pour cette enseignante.")
      return
    }

    setEnseignante(found.id, found.nom, found.niveau.nom)
  }

  const handleTeacherKeyDown = (event, teacherId) => {
    if (event.key !== 'Enter') return
    event.preventDefault()

    if (selectedId === teacherId) {
      handleConfirm()
      return
    }

    handleTeacherSelect(teacherId)
  }

  const handleTeacherSelect = (teacherId) => {
    setSelectedId(teacherId)
    setTeacherCode('')
    setTeacherError('')
  }

  const handleOpenTeacherAccess = () => {
    resetPresidenteAccess()
    resetDirectionAccess()
    setShowList(prev => !prev)
    setSelectedId('')
    setTeacherCode('')
    setTeacherError('')
  }

  const handleOpenPresidenteAccess = async () => {
    resetTeacherAccess()
    resetDirectionAccess()

    const shouldOpen = !showPresidenteAccess
    setShowPresidenteAccess(shouldOpen)
    setPresidentePassword('')
    setPresidenteError('')
    setPresidenteResetNotice('')
    setPresidenteResetPreviewToken('')

    const directory = await loadAccessDirectory(true)
    const email = directory?.presidente?.email || PRESIDENTE_DEFAULT_EMAIL
    setPresidenteEmail(email)
  }

  const handleOpenDirectionAccess = async () => {
    resetTeacherAccess()
    resetPresidenteAccess()
    setShowDirectionAccess(prev => !prev)
    setDirectionCode('')
    setDirectionError('')
    await loadAccessDirectory(true)
  }

  const handlePresidenteLogin = async () => {
    setPresidenteLoading(true)
    setPresidenteError('')
    setPresidenteResetNotice('')
    setPresidenteResetPreviewToken('')

    try {
      await enseignantesApi.loginPresidente({
        email: presidenteEmail.trim(),
        password: presidentePassword,
      })
      setDirectrice()
    } catch (error) {
      setPresidenteError(
        error.response?.data?.detail || "Impossible de se connecter à l'espace présidente."
      )
    } finally {
      setPresidenteLoading(false)
    }
  }

  const handlePresidenteForgotPassword = async () => {
    const email = (presidenteEmail || accessDirectory?.presidente?.email || PRESIDENTE_DEFAULT_EMAIL).trim()
    if (!email) {
      setPresidenteError("Impossible de déterminer l'adresse mail de la présidente.")
      return
    }

    setPresidenteResetLoading(true)
    setPresidenteError('')
    setPresidenteResetNotice('')
    setPresidenteResetPreviewToken('')

    try {
      const response = await enseignantesApi.requestPresidentePasswordReset(email)
      setPresidenteResetNotice(response.data.message || 'Lien de réinitialisation envoyé.')
      setPresidenteResetPreviewToken(response.data.preview_token || '')
      setPresidenteEmail(response.data.email || email)
    } catch (error) {
      setPresidenteError(
        error.response?.data?.detail || "Impossible d'envoyer le lien de réinitialisation."
      )
    } finally {
      setPresidenteResetLoading(false)
    }
  }

  const handleDirectionConfirm = () => {
    const expectedCode = accessDirectory?.direction?.find(entry => entry.roleVariant === 'directrice')?.accessCode

    if (!expectedCode) {
      setDirectionError("Impossible de charger le code d'accès de la direction.")
      return
    }

    if ((directionCode || '').trim() !== expectedCode) {
      setDirectionError("Code d'accès incorrect pour la directrice.")
      return
    }

    setAdministration()
  }

  return (
    <main style={{
      minHeight: '100vh',
      background: 'linear-gradient(135deg, #f5f3ff 0%, #ede9fe 50%, #f0fdfa 100%)',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      padding: 24, fontFamily: "'DM Sans', 'Segoe UI', sans-serif",
    }}>

      <div style={{ textAlign: 'center', marginBottom: 56 }}>
        <div style={{ fontSize: 56, marginBottom: 12 }}>🌈</div>
        <h1 style={{
          fontSize: 44, fontWeight: 900, margin: 0, letterSpacing: -1,
          background: 'linear-gradient(90deg, #7C3AED, #0F766E, #EA580C)',
          WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
        }}>
          Arc en Ciel
        </h1>
        <p style={{ fontSize: 16, color: '#6B7280', marginTop: 8, fontWeight: 500 }}>
          Plateforme d'évaluation pédagogique
        </p>
      </div>

      <div style={{
        display: 'flex', gap: 28, flexWrap: 'wrap',
        justifyContent: 'center', alignItems: 'flex-start',
      }}>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <button
            onClick={handleOpenTeacherAccess}
            onMouseEnter={() => setHovered('ens')}
            onMouseLeave={() => setHovered(null)}
            style={{
              minWidth: 220, minHeight: 90, borderRadius: 20, border: 'none',
              background: 'linear-gradient(135deg, #7C3AED, #9333EA)',
              color: '#fff', fontSize: 20, fontWeight: 800, cursor: 'pointer',
              display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: 6,
              boxShadow: hovered === 'ens'
                ? '0 10px 36px rgba(124,58,237,0.45)'
                : '0 4px 18px rgba(124,58,237,0.28)',
              transform: hovered === 'ens' ? 'translateY(-4px)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            <span style={{ fontSize: 30 }}>👩‍🏫</span>
            Enseignante
          </button>

          {showList && (
            <div style={{
              background: '#fff', borderRadius: 16, padding: 18,
              boxShadow: '0 8px 40px rgba(124,58,237,0.15)',
              border: '1.5px solid #EDE9FE', width: 290,
              animation: 'fadeSlide 0.2s ease',
            }}>
              <p style={{ fontSize: 13, color: '#7C3AED', fontWeight: 700, margin: '0 0 12px' }}>
                Sélectionnez votre nom :
              </p>

              {loading ? (
                <div style={{ textAlign: 'center', color: '#aaa', padding: '16px 0', fontSize: 13 }}>
                  ⏳ Chargement…
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                  {enseignantes.map(e => {
                    const isSelected = selectedId === e.id
                    return (
                      <button
                        key={e.id}
                        onClick={() => handleTeacherSelect(e.id)}
                        onKeyDown={event => handleTeacherKeyDown(event, e.id)}
                        style={{
                          width: '100%', padding: '10px 14px',
                          borderRadius: 10,
                          border: `2px solid ${isSelected ? '#7C3AED' : '#EDE9FE'}`,
                          background: isSelected ? '#F5F3FF' : '#FAFAFA',
                          color: isSelected ? '#7C3AED' : '#1a1640',
                          fontSize: 15, fontWeight: isSelected ? 700 : 400,
                          textAlign: 'left', cursor: 'pointer',
                          transition: 'all 0.15s',
                          boxShadow: isSelected ? '0 2px 8px rgba(124,58,237,0.15)' : 'none',
                        }}
                      >
                        {e.nom}
                      </button>
                    )
                  })}
                </div>
              )}

              {selectedId && (
                <>
                  <div style={{
                    fontSize: 12, color: '#7C3AED', marginBottom: 12,
                    background: '#F5F3FF', borderRadius: 8, padding: '6px 10px',
                  }}>
                    📚 {enseignantes.find(e => e.id === selectedId)?.niveau?.nom}
                  </div>

                  <input
                    type="password"
                    value={teacherCode}
                    onChange={event => {
                      setTeacherCode(event.target.value)
                      setTeacherError('')
                    }}
                    placeholder="Code d'accès"
                    style={{
                      width: '100%', padding: '11px 12px', borderRadius: 10,
                      border: '1.5px solid #DDD6FE', marginBottom: 12,
                      fontSize: 14, outline: 'none', boxSizing: 'border-box',
                    }}
                  />

                  {teacherError && (
                    <div style={{
                      marginBottom: 12,
                      fontSize: 12,
                      color: '#B91C1C',
                      background: '#FEF2F2',
                      border: '1px solid #FECACA',
                      borderRadius: 8,
                      padding: '8px 10px',
                    }}>
                      {teacherError}
                    </div>
                  )}
                </>
              )}

              <button
                onClick={handleConfirm}
                disabled={!selectedId || !teacherCode.trim()}
                style={{
                  width: '100%', padding: '12px 0', borderRadius: 10,
                  border: 'none', fontSize: 15, fontWeight: 700,
                  cursor: selectedId && teacherCode.trim() ? 'pointer' : 'not-allowed',
                  background: selectedId && teacherCode.trim()
                    ? 'linear-gradient(135deg, #7C3AED, #9333EA)'
                    : '#e5e5e5',
                  color: selectedId && teacherCode.trim() ? '#fff' : '#aaa',
                  boxShadow: selectedId && teacherCode.trim() ? '0 4px 14px rgba(124,58,237,0.3)' : 'none',
                  transition: 'all 0.15s',
                }}
              >
                Accéder →
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <button
            onClick={handleOpenPresidenteAccess}
            onMouseEnter={() => setHovered('dir')}
            onMouseLeave={() => setHovered(null)}
            style={{
              minWidth: 220, minHeight: 90, borderRadius: 20, border: 'none',
              background: 'linear-gradient(135deg, #0F766E, #0D9488)',
              color: '#fff', fontSize: 20, fontWeight: 800, cursor: 'pointer',
              display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: 6,
              boxShadow: hovered === 'dir'
                ? '0 10px 36px rgba(15,118,110,0.45)'
                : '0 4px 18px rgba(15,118,110,0.28)',
              transform: hovered === 'dir' ? 'translateY(-4px)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            <span style={{ fontSize: 30 }}>👩‍💼</span>
            Présidente
          </button>

          {showPresidenteAccess && (
            <div style={{
              background: '#fff', borderRadius: 16, padding: 18,
              boxShadow: '0 8px 40px rgba(15,118,110,0.15)',
              border: '1.5px solid #CCFBF1', width: 320,
              animation: 'fadeSlide 0.2s ease',
            }}>
              <p style={{ fontSize: 13, color: '#0F766E', fontWeight: 700, margin: '0 0 12px' }}>
                Connectez-vous avec l'adresse mail de la présidente :
              </p>

              <input
                type="email"
                value={presidenteEmail}
                onChange={event => {
                  setPresidenteEmail(event.target.value)
                  setPresidenteError('')
                }}
                placeholder="Adresse mail"
                style={{
                  width: '100%', padding: '11px 12px', borderRadius: 10,
                  border: '1.5px solid #99F6E4', marginBottom: 12,
                  fontSize: 14, outline: 'none', boxSizing: 'border-box',
                }}
              />

              <input
                type="password"
                value={presidentePassword}
                onChange={event => {
                  setPresidentePassword(event.target.value)
                  setPresidenteError('')
                }}
                placeholder="Mot de passe"
                onKeyDown={event => {
                  if (event.key === 'Enter' && presidenteEmail.trim() && presidentePassword.trim()) {
                    event.preventDefault()
                    handlePresidenteLogin()
                  }
                }}
                style={{
                  width: '100%', padding: '11px 12px', borderRadius: 10,
                  border: '1.5px solid #99F6E4', marginBottom: 12,
                  fontSize: 14, outline: 'none', boxSizing: 'border-box',
                }}
              />

              {presidenteError && (
                <div style={{
                  marginBottom: 12,
                  fontSize: 12,
                  color: '#B91C1C',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: 8,
                  padding: '8px 10px',
                }}>
                  {presidenteError}
                </div>
              )}

              {presidenteResetNotice && (
                <div style={{
                  marginBottom: 12,
                  fontSize: 12,
                  color: '#166534',
                  background: '#ECFDF5',
                  border: '1px solid #A7F3D0',
                  borderRadius: 8,
                  padding: '8px 10px',
                  lineHeight: 1.5,
                }}>
                  {presidenteResetNotice}
                </div>
              )}

              {presidenteResetPreviewLink && (
                <a
                  href={presidenteResetPreviewLink}
                  style={{
                    display: 'block',
                    marginBottom: 12,
                    fontSize: 12,
                    color: '#0F766E',
                    fontWeight: 700,
                    textDecoration: 'none',
                    background: '#F0FDFA',
                    border: '1px dashed #5EEAD4',
                    borderRadius: 8,
                    padding: '10px 12px',
                  }}
                >
                  Ouvrir le lien de réinitialisation
                </a>
              )}

              <button
                onClick={handlePresidenteLogin}
                disabled={!presidenteEmail.trim() || !presidentePassword.trim() || presidenteLoading}
                style={{
                  width: '100%', padding: '12px 0', borderRadius: 10,
                  border: 'none', fontSize: 15, fontWeight: 700,
                  cursor: presidenteEmail.trim() && presidentePassword.trim() && !presidenteLoading ? 'pointer' : 'not-allowed',
                  background: presidenteEmail.trim() && presidentePassword.trim() && !presidenteLoading
                    ? 'linear-gradient(135deg, #0F766E, #14B8A6)'
                    : '#e5e5e5',
                  color: presidenteEmail.trim() && presidentePassword.trim() && !presidenteLoading ? '#fff' : '#aaa',
                  boxShadow: presidenteEmail.trim() && presidentePassword.trim() && !presidenteLoading
                    ? '0 4px 14px rgba(15,118,110,0.24)'
                    : 'none',
                  transition: 'all 0.15s',
                }}
              >
                {presidenteLoading ? 'Connexion...' : 'Accéder →'}
              </button>

              <button
                type="button"
                onClick={handlePresidenteForgotPassword}
                disabled={presidenteResetLoading}
                style={{
                  marginTop: 10,
                  border: 'none',
                  background: 'transparent',
                  color: '#0F766E',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: presidenteResetLoading ? 'not-allowed' : 'pointer',
                  textDecoration: 'underline',
                }}
              >
                {presidenteResetLoading ? 'Envoi du lien...' : 'Mot de passe oublié ?'}
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <button
            onClick={handleOpenDirectionAccess}
            onMouseEnter={() => setHovered('admin')}
            onMouseLeave={() => setHovered(null)}
            style={{
              minWidth: 220, minHeight: 90, borderRadius: 20, border: 'none',
              background: 'linear-gradient(135deg, #1D4ED8, #2563EB)',
              color: '#fff', fontSize: 20, fontWeight: 800, cursor: 'pointer',
              display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: 6,
              boxShadow: hovered === 'admin'
                ? '0 10px 36px rgba(37,99,235,0.45)'
                : '0 4px 18px rgba(37,99,235,0.28)',
              transform: hovered === 'admin' ? 'translateY(-4px)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            <span style={{ fontSize: 30 }}>🏢</span>
            Directrice
          </button>

          {showDirectionAccess && (
            <div style={{
              background: '#fff', borderRadius: 16, padding: 18,
              boxShadow: '0 8px 40px rgba(37,99,235,0.15)',
              border: '1.5px solid #DBEAFE', width: 290,
              animation: 'fadeSlide 0.2s ease',
            }}>
              <p style={{ fontSize: 13, color: '#1D4ED8', fontWeight: 700, margin: '0 0 12px' }}>
                Saisissez le code d'accès de la directrice :
              </p>

              <input
                type="password"
                value={directionCode}
                onChange={event => {
                  setDirectionCode(event.target.value)
                  setDirectionError('')
                }}
                placeholder={directoryLoading ? 'Chargement...' : "Code d'accès"}
                disabled={directoryLoading}
                style={{
                  width: '100%', padding: '11px 12px', borderRadius: 10,
                  border: '1.5px solid #BFDBFE', marginBottom: 12,
                  fontSize: 14, outline: 'none', boxSizing: 'border-box',
                }}
              />

              {directionError && (
                <div style={{
                  marginBottom: 12,
                  fontSize: 12,
                  color: '#B91C1C',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: 8,
                  padding: '8px 10px',
                }}>
                  {directionError}
                </div>
              )}

              <button
                onClick={handleDirectionConfirm}
                disabled={!directionCode.trim() || directoryLoading}
                style={{
                  width: '100%', padding: '12px 0', borderRadius: 10,
                  border: 'none', fontSize: 15, fontWeight: 700,
                  cursor: directionCode.trim() && !directoryLoading ? 'pointer' : 'not-allowed',
                  background: directionCode.trim() && !directoryLoading
                    ? 'linear-gradient(135deg, #1D4ED8, #2563EB)'
                    : '#e5e5e5',
                  color: directionCode.trim() && !directoryLoading ? '#fff' : '#aaa',
                  boxShadow: directionCode.trim() && !directoryLoading ? '0 4px 14px rgba(37,99,235,0.3)' : 'none',
                  transition: 'all 0.15s',
                }}
              >
                Accéder →
              </button>
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes fadeSlide {
          from { opacity: 0; transform: translateY(-8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </main>
  )
}
