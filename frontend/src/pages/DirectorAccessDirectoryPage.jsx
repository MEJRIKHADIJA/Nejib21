import { useEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { enseignantesApi } from '../api/client'
import { useProfile } from '../context/ProfileContext'

function getDraftKey(type, id) {
  return `${type}:${id}`
}

function buildDraftCodes(nextDirectory) {
  const drafts = {}

  ;(nextDirectory.direction || []).forEach(entry => {
    drafts[getDraftKey('direction', entry.id)] = entry.accessCode || ''
  })

  ;(nextDirectory.enseignantes || []).forEach(teacher => {
    drafts[getDraftKey('teacher', teacher.id)] = teacher.accessCode || ''
  })

  return drafts
}

export default function DirectorAccessDirectoryPage() {
  const { profile } = useProfile()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(null)
  const [savingKey, setSavingKey] = useState('')
  const [directory, setDirectory] = useState({ enseignantes: [], direction: [], presidente: null })
  const [draftCodes, setDraftCodes] = useState({})
  const [presidentePassword, setPresidentePassword] = useState('')
  const [presidentePasswordConfirm, setPresidentePasswordConfirm] = useState('')
  const [presidentePasswordSaving, setPresidentePasswordSaving] = useState(false)

  async function loadDirectory() {
    setLoading(true)
    setError('')

    try {
      const response = await enseignantesApi.getAccessDirectory()
      const nextDirectory = {
        enseignantes: response.data.enseignantes || [],
        direction: response.data.direction || [],
        presidente: response.data.presidente || null,
      }

      setDirectory(nextDirectory)
      setDraftCodes(buildDraftCodes(nextDirectory))
    } catch (loadError) {
      setError("Impossible de charger l'annuaire des codes d'accès.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setError('')

      try {
        const response = await enseignantesApi.getAccessDirectory()
        if (cancelled) return

        const nextDirectory = {
          enseignantes: response.data.enseignantes || [],
          direction: response.data.direction || [],
          presidente: response.data.presidente || null,
        }

        setDirectory(nextDirectory)
        setDraftCodes(buildDraftCodes(nextDirectory))
      } catch (loadError) {
        if (cancelled) return
        setError("Impossible de charger l'annuaire des codes d'accès.")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()

    return () => {
      cancelled = true
    }
  }, [])

  if (profile.roleVariant !== 'presidente') {
    return <Navigate to="/directrice/rapport" replace />
  }

  const directionAccess = directory.direction?.[0] || null

  const updateDraftCode = (key, value) => {
    setDraftCodes(prev => ({
      ...prev,
      [key]: value,
    }))
    setNotice(null)
  }

  const handleSaveTeacherCode = async (teacher) => {
    const key = getDraftKey('teacher', teacher.id)
    const nextCode = (draftCodes[key] || '').trim()

    if (!nextCode) {
      setNotice({ type: 'error', text: "Le code d'accès de l'enseignante ne peut pas être vide." })
      return false
    }

    setSavingKey(key)
    setNotice(null)

    try {
      const response = await enseignantesApi.updateAccessCode(teacher.id, nextCode)
      const updatedTeacher = response.data

      setDirectory(prev => ({
        ...prev,
        enseignantes: prev.enseignantes.map(entry => (
          entry.id === updatedTeacher.id ? updatedTeacher : entry
        )),
      }))
      setDraftCodes(prev => ({
        ...prev,
        [key]: updatedTeacher.accessCode || '',
      }))
      setNotice({ type: 'success', text: `Code enregistré pour ${updatedTeacher.nom}.` })
      return true
    } catch (saveError) {
      setNotice({
        type: 'error',
        text: saveError.response?.data?.detail || "Impossible d'enregistrer ce code.",
      })
      return false
    } finally {
      setSavingKey('')
    }
  }

  const handleSaveDirectionCode = async (entry) => {
    const key = getDraftKey('direction', entry.id)
    const nextCode = (draftCodes[key] || '').trim()

    if (!nextCode) {
      setNotice({ type: 'error', text: "Le code d'accès de la directrice ne peut pas être vide." })
      return false
    }

    setSavingKey(key)
    setNotice(null)

    try {
      const response = await enseignantesApi.updateDirectionAccessCode(entry.id, nextCode)
      const updatedEntry = response.data

      setDirectory(prev => ({
        ...prev,
        direction: prev.direction.map(directionItem => (
          directionItem.id === updatedEntry.id ? updatedEntry : directionItem
        )),
      }))
      setDraftCodes(prev => ({
        ...prev,
        [key]: updatedEntry.accessCode || '',
      }))
      setNotice({ type: 'success', text: `Code enregistré pour ${updatedEntry.nom}.` })
      return true
    } catch (saveError) {
      setNotice({
        type: 'error',
        text: saveError.response?.data?.detail || "Impossible d'enregistrer ce code.",
      })
      return false
    } finally {
      setSavingKey('')
    }
  }

  const handleSavePresidentePassword = async () => {
    const nextPassword = presidentePassword.trim()
    const nextPasswordConfirm = presidentePasswordConfirm.trim()

    if (nextPassword.length < 8) {
      setNotice({ type: 'error', text: 'Le mot de passe présidente doit contenir au moins 8 caractères.' })
      return
    }

    if (nextPassword !== nextPasswordConfirm) {
      setNotice({ type: 'error', text: 'La confirmation du mot de passe présidente ne correspond pas.' })
      return
    }

    setPresidentePasswordSaving(true)
    setNotice(null)

    try {
      const response = await enseignantesApi.updatePresidentePassword(nextPassword)
      setDirectory(prev => ({
        ...prev,
        presidente: response.data,
      }))
      setPresidentePassword('')
      setPresidentePasswordConfirm('')
      setNotice({ type: 'success', text: 'Mot de passe présidente enregistré.' })
    } catch (saveError) {
      setNotice({
        type: 'error',
        text: saveError.response?.data?.detail || "Impossible d'enregistrer le mot de passe présidente.",
      })
    } finally {
      setPresidentePasswordSaving(false)
    }
  }

  return (
    <div style={pageStyle}>
      <section style={heroStyle}>
        <span style={heroBadgeStyle}>Présidente</span>
        <h1 style={heroTitleStyle}>Codes d'accès et sécurité</h1>
        <p style={heroTextStyle}>
          Retrouvez la liste complète des enseignantes avec leurs codes d'accès,
          le code de la directrice et le mot de passe de la présidente.
        </p>

        <div style={heroActionsStyle}>
          <button
            type="button"
            onClick={loadDirectory}
            style={heroButtonStyle}
          >
            Actualiser la liste
          </button>
        </div>
      </section>

      {notice && (
        <section style={notice.type === 'success' ? successNoticeStyle : errorNoticeStyle}>
          {notice.text}
        </section>
      )}

      {error && (
        <section style={errorNoticeStyle}>
          {error}
        </section>
      )}

      {loading ? (
        <section style={panelStyle}>
          <div style={emptyStateStyle}>Chargement des codes d'accès...</div>
        </section>
      ) : (
        <>
          {directory.presidente && (
            <section style={panelStyle}>
              <div style={panelHeaderStyle}>
                <div>
                  <div style={sectionTagStyle}>Présidente</div>
                  <h2 style={panelTitleStyle}>Accès mail et mot de passe</h2>
                  <p style={panelSubStyle}>
                    L’adresse mail de connexion est fixe et le mot de passe peut être changé ici.
                  </p>
                </div>
              </div>

              <div style={presidentInfoCardStyle}>
                <div>
                  <div style={personNameStyle}>{directory.presidente.nom}</div>
                  <div style={personMetaStyle}>Adresse mail de connexion</div>
                </div>
                <div style={emailBadgeStyle}>{directory.presidente.email}</div>
              </div>

              <div style={passwordPanelStyle}>
                <input
                  type="password"
                  value={presidentePassword}
                  onChange={(event) => {
                    setPresidentePassword(event.target.value)
                    setNotice(null)
                  }}
                  placeholder="Nouveau mot de passe"
                  style={inputStyle}
                />

                <input
                  type="password"
                  value={presidentePasswordConfirm}
                  onChange={(event) => {
                    setPresidentePasswordConfirm(event.target.value)
                    setNotice(null)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      handleSavePresidentePassword()
                    }
                  }}
                  placeholder="Confirmer le mot de passe"
                  style={inputStyle}
                />

                <button
                  type="button"
                  onClick={handleSavePresidentePassword}
                  disabled={
                    presidentePasswordSaving
                    || !presidentePassword.trim()
                    || !presidentePasswordConfirm.trim()
                  }
                  style={{
                    ...saveButtonStyle,
                    background: presidentePasswordSaving
                      || !presidentePassword.trim()
                      || !presidentePasswordConfirm.trim()
                      ? '#d1d5db'
                      : '#0f766e',
                    boxShadow: presidentePasswordSaving
                      || !presidentePassword.trim()
                      || !presidentePasswordConfirm.trim()
                      ? 'none'
                      : '0 10px 24px rgba(15,118,110,0.18)',
                  }}
                >
                  {presidentePasswordSaving ? 'Enregistrement...' : 'Enregistrer le mot de passe'}
                </button>
              </div>
            </section>
          )}

          {directionAccess && (
            <section style={panelStyle}>
              <div style={panelHeaderStyle}>
                <div>
                  <div style={sectionTagStyle}>Direction</div>
                  <h2 style={panelTitleStyle}>Code de la directrice</h2>
                  <p style={panelSubStyle}>
                    Ce code permet d'ouvrir l'espace directrice depuis la page d'accueil.
                  </p>
                </div>
              </div>

              <AccessCodeCard
                title={directionAccess.nom}
                meta="Accès à l'espace directrice"
                value={draftCodes[getDraftKey('direction', directionAccess.id)] || ''}
                originalValue={directionAccess.accessCode || ''}
                onChange={(value) => updateDraftCode(getDraftKey('direction', directionAccess.id), value)}
                onSave={() => handleSaveDirectionCode(directionAccess)}
                saving={savingKey === getDraftKey('direction', directionAccess.id)}
                accent="blue"
              />
            </section>
          )}

          <section style={panelStyle}>
            <div style={panelHeaderStyle}>
              <div>
                <div style={sectionTagStyle}>Enseignantes</div>
                <h2 style={panelTitleStyle}>Liste des noms et des codes</h2>
                <p style={panelSubStyle}>
                  Chaque enseignante a son propre code. Vous pouvez le consulter et le modifier ici.
                </p>
              </div>
            </div>

            {directory.enseignantes.length === 0 ? (
              <div style={emptyStateStyle}>Aucune enseignante trouvée.</div>
            ) : (
              <div style={gridStyle}>
                {directory.enseignantes.map(teacher => {
                  const draftKey = getDraftKey('teacher', teacher.id)
                  return (
                    <AccessCodeCard
                      key={teacher.id}
                      title={teacher.nom}
                      meta={teacher.niveau?.nom || 'Classe non renseignée'}
                      value={draftCodes[draftKey] || ''}
                      originalValue={teacher.accessCode || ''}
                      onChange={(value) => updateDraftCode(draftKey, value)}
                      onSave={() => handleSaveTeacherCode(teacher)}
                      saving={savingKey === draftKey}
                    />
                  )
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function AccessCodeCard({
  title,
  meta,
  value,
  originalValue,
  onChange,
  onSave,
  saving,
  accent = 'green',
}) {
  const [isEditing, setIsEditing] = useState(false)
  const inputRef = useRef(null)
  const changed = value !== originalValue

  useEffect(() => {
    if (!isEditing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [isEditing])

  const palette = accent === 'blue'
    ? {
        background: '#eff6ff',
        border: '#bfdbfe',
        inputBorder: '#93c5fd',
        button: '#1d4ed8',
      }
    : {
        background: '#f8fcfb',
        border: '#d9ece9',
        inputBorder: '#b9dbd6',
        button: '#0f766e',
      }

  const handleStartEditing = () => {
    setIsEditing(true)
  }

  const handleCancelEditing = () => {
    onChange(originalValue || '')
    setIsEditing(false)
  }

  const handleSave = async () => {
    const saved = await onSave()
    if (saved) {
      setIsEditing(false)
    }
  }

  return (
    <div style={{ ...cardStyle, background: palette.background, borderColor: palette.border }}>
      <div>
        <div style={personNameStyle}>{title}</div>
        <div style={personMetaStyle}>{meta}</div>
      </div>

      <div style={editorStyle}>
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && isEditing) {
              event.preventDefault()
              handleSave()
            }
          }}
          placeholder="Code d'accès"
          readOnly={!isEditing}
          style={{
            ...inputStyle,
            borderColor: palette.inputBorder,
            opacity: isEditing ? 1 : 0.7,
            background: isEditing ? '#fff' : 'rgba(255,255,255,0.75)',
          }}
        />

        {!isEditing ? (
          <button
            type="button"
            onClick={handleStartEditing}
            style={{
              ...saveButtonStyle,
              background: palette.button,
              boxShadow: '0 10px 24px rgba(15,118,110,0.18)',
            }}
          >
            Modifier
          </button>
        ) : (
          <div style={actionRowStyle}>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !value.trim() || !changed}
              style={{
                ...saveButtonStyle,
                background: saving || !value.trim() || !changed ? '#d1d5db' : palette.button,
                boxShadow: saving || !value.trim() || !changed ? 'none' : '0 10px 24px rgba(15,118,110,0.18)',
              }}
            >
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>

            <button
              type="button"
              onClick={handleCancelEditing}
              disabled={saving}
              style={cancelButtonStyle}
            >
              Annuler
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

const pageStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 24,
}

const heroStyle = {
  background: 'linear-gradient(135deg, #0f4c45 0%, #0f766e 52%, #14b8a6 100%)',
  borderRadius: 24,
  padding: '36px 32px',
  color: '#fff',
  boxShadow: '0 16px 38px rgba(15,118,110,0.24)',
}

const heroBadgeStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '5px 12px',
  borderRadius: 999,
  background: 'rgba(255,255,255,0.18)',
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: 0.6,
  textTransform: 'uppercase',
}

const heroTitleStyle = {
  fontSize: 34,
  fontWeight: 900,
  margin: '16px 0 10px',
}

const heroTextStyle = {
  maxWidth: 760,
  lineHeight: 1.7,
  color: 'rgba(255,255,255,0.88)',
  fontSize: 15,
}

const heroActionsStyle = {
  marginTop: 22,
  display: 'flex',
  gap: 12,
  flexWrap: 'wrap',
}

const heroButtonStyle = {
  border: 'none',
  borderRadius: 12,
  padding: '12px 18px',
  background: '#ffffff',
  color: '#0f766e',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
  boxShadow: '0 10px 26px rgba(255,255,255,0.18)',
}

const panelStyle = {
  background: '#fff',
  borderRadius: 22,
  padding: 22,
  border: '1px solid #dbe7e5',
  boxShadow: '0 10px 30px rgba(15,23,42,0.06)',
}

const panelHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: 16,
  marginBottom: 18,
  flexWrap: 'wrap',
}

const panelTitleStyle = {
  fontSize: 22,
  fontWeight: 800,
  color: '#103431',
  margin: '6px 0 4px',
}

const panelSubStyle = {
  fontSize: 14,
  color: '#5f7b78',
  lineHeight: 1.5,
}

const sectionTagStyle = {
  display: 'inline-flex',
  padding: '4px 10px',
  borderRadius: 999,
  background: '#ddf5f0',
  color: '#0f766e',
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.7,
}

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
  gap: 14,
}

const presidentInfoCardStyle = {
  borderRadius: 18,
  border: '1px solid #99F6E4',
  background: '#F0FDFA',
  padding: 18,
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 16,
  flexWrap: 'wrap',
}

const cardStyle = {
  borderRadius: 18,
  border: '1px solid',
  padding: 18,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
}

const personNameStyle = {
  fontSize: 16,
  fontWeight: 800,
  color: '#103431',
}

const personMetaStyle = {
  marginTop: 4,
  fontSize: 13,
  color: '#5f7b78',
}

const emailBadgeStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 180,
  padding: '10px 14px',
  borderRadius: 12,
  background: '#102231',
  color: '#fff',
  fontSize: 14,
  fontWeight: 800,
}

const editorStyle = {
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  alignItems: 'center',
}

const passwordPanelStyle = {
  display: 'grid',
  gap: 12,
  marginTop: 16,
}

const actionRowStyle = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
}

const inputStyle = {
  flex: 1,
  minWidth: 180,
  padding: '11px 12px',
  borderRadius: 12,
  border: '1.5px solid',
  background: '#fff',
  color: '#102231',
  fontSize: 14,
  outline: 'none',
}

const saveButtonStyle = {
  border: 'none',
  borderRadius: 12,
  padding: '11px 16px',
  color: '#fff',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
}

const cancelButtonStyle = {
  border: '1px solid #cbd5e1',
  borderRadius: 12,
  padding: '11px 16px',
  background: '#fff',
  color: '#475569',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
}

const emptyStateStyle = {
  borderRadius: 16,
  padding: '18px 16px',
  background: '#f6fbfa',
  border: '1px dashed #c7ded9',
  color: '#5f7b78',
}

const successNoticeStyle = {
  borderRadius: 16,
  padding: '18px 16px',
  background: '#ecfdf5',
  border: '1px solid #a7f3d0',
  color: '#166534',
}

const errorNoticeStyle = {
  borderRadius: 16,
  padding: '18px 16px',
  background: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#991b1b',
}
