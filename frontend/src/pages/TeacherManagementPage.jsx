import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { enseignantesApi, studentsApi } from '../api/client'
import { getClassLabel } from '../constants/director'
import { useProfile } from '../context/ProfileContext'

const EMPTY_FORM = {
  nom: '',
  niveauId: '',
  accessCode: '',
}

function sortTeachers(list) {
  return [...list].sort((a, b) => {
    const orderA = a.niveau?.ordre || 999
    const orderB = b.niveau?.ordre || 999
    if (orderA !== orderB) return orderA - orderB
    return (a.nom || '').localeCompare(b.nom || '', 'fr', { sensitivity: 'base' })
  })
}

function buildDrafts(teachers) {
  return teachers.reduce((acc, teacher) => {
    acc[teacher.id] = {
      nom: teacher.nom || '',
      niveauId: teacher.niveauId || '',
      accessCode: teacher.accessCode || '',
    }
    return acc
  }, {})
}

function getEditableLevels(levels, teachers, teacher) {
  const occupiedByOtherTeachers = new Set(
    teachers
      .filter(item => item.id !== teacher.id)
      .map(item => item.niveauId)
  )

  return levels.filter(level => (
    level.id === teacher.niveauId || !occupiedByOtherTeachers.has(level.id)
  ))
}

export default function TeacherManagementPage() {
  const navigate = useNavigate()
  const { profile } = useProfile()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(null)
  const [savingKey, setSavingKey] = useState('')
  const [teachers, setTeachers] = useState([])
  const [levels, setLevels] = useState([])
  const [studentsByClass, setStudentsByClass] = useState({})
  const [drafts, setDrafts] = useState({})
  const [editingTeacherId, setEditingTeacherId] = useState('')
  const [createForm, setCreateForm] = useState(EMPTY_FORM)

  useEffect(() => {
    let cancelled = false

    async function loadPage() {
      setLoading(true)
      setError('')

      try {
        const [teachersResponse, levelsResponse] = await Promise.all([
          enseignantesApi.getAll(),
          enseignantesApi.getLevels(),
        ])

        if (cancelled) return

        const teacherList = sortTeachers(teachersResponse.data || [])
        const levelList = (levelsResponse.data.niveaux || [])
          .slice()
          .sort((a, b) => (a.ordre || 999) - (b.ordre || 999))

        const classKeys = Array.from(
          new Set(levelList.map(level => level.classKey).filter(Boolean))
        )

        const studentResponses = await Promise.all(
          classKeys.map(classKey => studentsApi.getStudentsByClass(classKey))
        )

        if (cancelled) return

        const nextStudentsByClass = studentResponses.reduce((acc, response, index) => {
          acc[classKeys[index]] = response.data.students || []
          return acc
        }, {})

        setTeachers(teacherList)
        setLevels(levelList)
        setStudentsByClass(nextStudentsByClass)
        setDrafts(buildDrafts(teacherList))
      } catch (loadError) {
        if (cancelled) return
        setError(
          loadError.response?.data?.detail || "Impossible de charger la gestion des éducatrices."
        )
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadPage()

    return () => {
      cancelled = true
    }
  }, [])

  const unassignedLevels = useMemo(() => {
    const occupiedLevelIds = new Set(teachers.map(teacher => teacher.niveauId))
    return levels.filter(level => !occupiedLevelIds.has(level.id))
  }, [levels, teachers])

  if (profile.roleVariant !== 'presidente') {
    return <Navigate to="/directrice/rapport" replace />
  }

  const updateDraft = (teacherId, field, value) => {
    setDrafts(prev => ({
      ...prev,
      [teacherId]: {
        ...prev[teacherId],
        [field]: value,
      },
    }))
    setNotice(null)
  }

  const handleStartEdit = (teacher) => {
    setDrafts(prev => ({
      ...prev,
      [teacher.id]: {
        nom: teacher.nom || '',
        niveauId: teacher.niveauId || '',
        accessCode: teacher.accessCode || '',
      },
    }))
    setEditingTeacherId(teacher.id)
    setNotice(null)
    setError('')
  }

  const handleCancelEdit = (teacher) => {
    setDrafts(prev => ({
      ...prev,
      [teacher.id]: {
        nom: teacher.nom || '',
        niveauId: teacher.niveauId || '',
        accessCode: teacher.accessCode || '',
      },
    }))
    setEditingTeacherId('')
  }

  const handleSaveTeacher = async (teacher) => {
    const draft = drafts[teacher.id] || {}
    const payload = {
      nom: (draft.nom || '').trim(),
      niveau_id: draft.niveauId || '',
      access_code: (draft.accessCode || '').trim(),
    }

    if (!payload.nom || !payload.niveau_id || !payload.access_code) {
      setNotice({
        type: 'error',
        text: "Le nom, le niveau et le code d'accès sont obligatoires.",
      })
      return
    }

    setSavingKey(teacher.id)
    setNotice(null)
    setError('')

    try {
      const response = await enseignantesApi.update(teacher.id, payload)
      const updatedTeacher = response.data

      setTeachers(prev => sortTeachers(
        prev.map(item => (item.id === updatedTeacher.id ? updatedTeacher : item))
      ))
      setDrafts(prev => ({
        ...prev,
        [teacher.id]: {
          nom: updatedTeacher.nom || '',
          niveauId: updatedTeacher.niveauId || '',
          accessCode: updatedTeacher.accessCode || '',
        },
      }))
      setEditingTeacherId('')
      setNotice({
        type: 'success',
        text: `Éducatrice enregistrée pour ${updatedTeacher.niveau?.nom || 'ce niveau'}.`,
      })
    } catch (saveError) {
      setNotice({
        type: 'error',
        text: saveError.response?.data?.detail || "Impossible d'enregistrer cette éducatrice.",
      })
    } finally {
      setSavingKey('')
    }
  }

  const handleCreateTeacher = async () => {
    const payload = {
      nom: createForm.nom.trim(),
      niveau_id: createForm.niveauId,
      access_code: createForm.accessCode.trim() || undefined,
    }

    if (!payload.nom || !payload.niveau_id) {
      setNotice({
        type: 'error',
        text: 'Le nom et le niveau sont obligatoires pour ajouter une éducatrice.',
      })
      return
    }

    setSavingKey('create')
    setNotice(null)
    setError('')

    try {
      const response = await enseignantesApi.create(payload)
      const createdTeacher = response.data
      const nextTeachers = sortTeachers([...teachers, createdTeacher])

      setTeachers(nextTeachers)
      setDrafts(buildDrafts(nextTeachers))
      setCreateForm(EMPTY_FORM)
      setNotice({
        type: 'success',
        text: `${createdTeacher.nom} a été ajoutée au ${createdTeacher.niveau?.nom || 'niveau sélectionné'}.`,
      })
    } catch (createError) {
      setNotice({
        type: 'error',
        text: createError.response?.data?.detail || "Impossible d'ajouter cette éducatrice.",
      })
    } finally {
      setSavingKey('')
    }
  }

  return (
    <div style={pageStyle}>
      <section style={heroStyle}>
        <span style={heroBadgeStyle}>Présidente</span>
        <h1 style={heroTitleStyle}>Éducatrices et niveaux</h1>
        <p style={heroTextStyle}>
          Gérez l’éducatrice de chaque niveau, consultez les élèves de la classe attribuée
          et mettez à jour les informations quand une affectation change.
        </p>

        <div style={heroActionRowStyle}>
          <button
            type="button"
            onClick={() => navigate('/directrice/rapport')}
            style={heroSecondaryButtonStyle}
          >
            Retour au rapport
          </button>
        </div>
      </section>

      {notice && (
        <section style={notice.type === 'success' ? successNoticeStyle : errorNoticeStyle}>
          {notice.text}
        </section>
      )}

      {error && (
        <section style={errorNoticeStyle}>{error}</section>
      )}

      <section style={panelStyle}>
        <div style={panelHeaderStyle}>
          <div>
            <div style={sectionTagStyle}>Ajout</div>
            <h2 style={panelTitleStyle}>Ajouter une éducatrice</h2>
            <p style={panelSubStyle}>
              Utilisez ce formulaire quand un niveau n’a pas encore d’éducatrice attribuée.
            </p>
          </div>
        </div>

        {loading ? (
          <div style={emptyStateStyle}>Chargement des niveaux...</div>
        ) : unassignedLevels.length === 0 ? (
          <div style={infoStateStyle}>
            Tous les niveaux ont déjà une éducatrice. Utilisez <strong>Modifier</strong> ci-dessous
            pour remplacer l’éducatrice d’un niveau existant.
          </div>
        ) : (
          <div style={formGridStyle}>
            <input
              type="text"
              value={createForm.nom}
              onChange={(event) => {
                setCreateForm(prev => ({ ...prev, nom: event.target.value }))
                setNotice(null)
              }}
              placeholder="Nom de l'éducatrice"
              style={inputStyle}
            />

            <select
              value={createForm.niveauId}
              onChange={(event) => {
                setCreateForm(prev => ({ ...prev, niveauId: event.target.value }))
                setNotice(null)
              }}
              style={inputStyle}
            >
              <option value="">Choisir un niveau</option>
              {unassignedLevels.map(level => (
                <option key={level.id} value={level.id}>
                  {level.nom}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={createForm.accessCode}
              onChange={(event) => {
                setCreateForm(prev => ({ ...prev, accessCode: event.target.value }))
                setNotice(null)
              }}
              placeholder="Code d'accès (optionnel)"
              style={inputStyle}
            />

            <button
              type="button"
              onClick={handleCreateTeacher}
              disabled={savingKey === 'create'}
              style={{
                ...primaryButtonStyle,
                opacity: savingKey === 'create' ? 0.7 : 1,
                cursor: savingKey === 'create' ? 'wait' : 'pointer',
              }}
            >
              {savingKey === 'create' ? 'Enregistrement...' : 'Ajouter l’éducatrice'}
            </button>
          </div>
        )}
      </section>

      <section style={panelStyle}>
        <div style={panelHeaderStyle}>
          <div>
            <div style={sectionTagStyle}>Niveaux</div>
            <h2 style={panelTitleStyle}>Éducatrices par niveau</h2>
            <p style={panelSubStyle}>
              Chaque carte affiche le niveau attribué et la liste des élèves liés à cette éducatrice.
            </p>
          </div>
        </div>

        {loading ? (
          <div style={emptyStateStyle}>Chargement des éducatrices...</div>
        ) : teachers.length === 0 ? (
          <div style={emptyStateStyle}>Aucune éducatrice trouvée.</div>
        ) : (
          <div style={cardsGridStyle}>
            {teachers.map(teacher => {
              const draft = drafts[teacher.id] || {}
              const isEditing = editingTeacherId === teacher.id
              const classKey = teacher.classKey || teacher.niveau?.classKey || ''
              const assignedStudents = studentsByClass[classKey] || []
              const editableLevels = getEditableLevels(levels, teachers, teacher)

              return (
                <article key={teacher.id} style={cardStyle}>
                  <div style={cardHeaderStyle}>
                    <div>
                      <div style={levelBadgeStyle}>{teacher.niveau?.nom || 'Niveau non défini'}</div>
                      <h3 style={cardTitleStyle}>{teacher.nom}</h3>
                      <div style={cardMetaStyle}>
                        Classe liée : {classKey ? getClassLabel(classKey) : 'Non définie'}
                      </div>
                    </div>

                    {!isEditing ? (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(teacher)}
                        style={secondaryButtonStyle}
                      >
                        Modifier
                      </button>
                    ) : (
                      <div style={inlineActionsStyle}>
                        <button
                          type="button"
                          onClick={() => handleSaveTeacher(teacher)}
                          disabled={savingKey === teacher.id}
                          style={{
                            ...primaryButtonStyle,
                            minWidth: 120,
                            opacity: savingKey === teacher.id ? 0.7 : 1,
                            cursor: savingKey === teacher.id ? 'wait' : 'pointer',
                          }}
                        >
                          {savingKey === teacher.id ? 'Enregistrement...' : 'Enregistrer'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCancelEdit(teacher)}
                          disabled={savingKey === teacher.id}
                          style={ghostButtonStyle}
                        >
                          Annuler
                        </button>
                      </div>
                    )}
                  </div>

                  <div style={detailsGridStyle}>
                    <div>
                      <div style={fieldLabelStyle}>Nom</div>
                      {isEditing ? (
                        <input
                          type="text"
                          value={draft.nom || ''}
                          onChange={(event) => updateDraft(teacher.id, 'nom', event.target.value)}
                          style={inputStyle}
                        />
                      ) : (
                        <div style={fieldValueStyle}>{teacher.nom}</div>
                      )}
                    </div>

                    <div>
                      <div style={fieldLabelStyle}>Niveau attribué</div>
                      {isEditing ? (
                        <select
                          value={draft.niveauId || ''}
                          onChange={(event) => updateDraft(teacher.id, 'niveauId', event.target.value)}
                          style={inputStyle}
                        >
                          {editableLevels.map(level => (
                            <option key={level.id} value={level.id}>
                              {level.nom}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <div style={fieldValueStyle}>{teacher.niveau?.nom || 'Non défini'}</div>
                      )}
                    </div>

                    <div>
                      <div style={fieldLabelStyle}>Code d'accès</div>
                      {isEditing ? (
                        <input
                          type="text"
                          value={draft.accessCode || ''}
                          onChange={(event) => updateDraft(teacher.id, 'accessCode', event.target.value)}
                          style={inputStyle}
                        />
                      ) : (
                        <div style={fieldValueStyle}>{teacher.accessCode || 'Non défini'}</div>
                      )}
                    </div>
                  </div>

                  <div style={studentSectionStyle}>
                    <div style={studentSectionHeaderStyle}>
                      <div>
                        <div style={fieldLabelStyle}>Élèves de cette éducatrice</div>
                        <div style={studentCounterStyle}>
                          {assignedStudents.length} élève(s) dans {classKey ? getClassLabel(classKey) : 'ce niveau'}
                        </div>
                      </div>
                    </div>

                    {assignedStudents.length === 0 ? (
                      <div style={miniEmptyStateStyle}>
                        Aucun élève trouvé pour cette classe.
                      </div>
                    ) : (
                      <div style={studentListStyle}>
                        {assignedStudents.map(student => (
                          <div key={student.id} style={studentChipStyle}>
                            <span style={studentChipNameStyle}>{student.name}</span>
                            <span style={studentChipIdStyle}>{student.id}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

const pageStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 24,
}

const heroStyle = {
  background: 'linear-gradient(135deg, #12423c 0%, #0f766e 54%, #38b2ac 100%)',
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

const heroActionRowStyle = {
  marginTop: 24,
  display: 'flex',
  gap: 12,
  flexWrap: 'wrap',
}

const heroSecondaryButtonStyle = {
  border: '1px solid rgba(255,255,255,0.24)',
  borderRadius: 12,
  padding: '12px 18px',
  background: 'rgba(255,255,255,0.12)',
  color: '#fff',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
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

const formGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 12,
  alignItems: 'center',
}

const cardsGridStyle = {
  display: 'grid',
  gap: 16,
}

const cardStyle = {
  borderRadius: 20,
  border: '1px solid #d9ece9',
  background: '#f8fcfb',
  padding: 18,
  display: 'grid',
  gap: 18,
}

const cardHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: 14,
  flexWrap: 'wrap',
}

const levelBadgeStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  borderRadius: 999,
  padding: '7px 12px',
  background: '#e0f2fe',
  color: '#1d4ed8',
  fontSize: 12,
  fontWeight: 700,
  marginBottom: 10,
}

const cardTitleStyle = {
  margin: 0,
  fontSize: 22,
  fontWeight: 800,
  color: '#103431',
}

const cardMetaStyle = {
  marginTop: 6,
  fontSize: 13,
  color: '#5f7b78',
}

const detailsGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 14,
}

const fieldLabelStyle = {
  fontSize: 12,
  color: '#6b7f7d',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  marginBottom: 8,
}

const fieldValueStyle = {
  minHeight: 46,
  display: 'flex',
  alignItems: 'center',
  borderRadius: 12,
  padding: '12px 14px',
  background: '#fff',
  border: '1px solid #d7e8e5',
  color: '#163a37',
  fontSize: 14,
  fontWeight: 600,
}

const inputStyle = {
  width: '100%',
  minHeight: 46,
  borderRadius: 12,
  border: '1px solid #cbd5e1',
  padding: '12px 14px',
  fontSize: 14,
  color: '#102231',
  background: '#fff',
  outline: 'none',
  boxSizing: 'border-box',
}

const inlineActionsStyle = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
}

const primaryButtonStyle = {
  border: 'none',
  borderRadius: 12,
  padding: '12px 16px',
  background: '#0f766e',
  color: '#fff',
  fontSize: 14,
  fontWeight: 700,
  boxShadow: '0 10px 24px rgba(15,118,110,0.18)',
}

const secondaryButtonStyle = {
  border: '1px solid #99f6e4',
  borderRadius: 12,
  padding: '11px 16px',
  background: '#f0fdfa',
  color: '#0f766e',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
}

const ghostButtonStyle = {
  border: '1px solid #cbd5e1',
  borderRadius: 12,
  padding: '11px 16px',
  background: '#fff',
  color: '#475569',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
}

const studentSectionStyle = {
  borderRadius: 16,
  padding: 16,
  background: '#fff',
  border: '1px solid #dbe7e5',
  display: 'grid',
  gap: 14,
}

const studentSectionHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 12,
  flexWrap: 'wrap',
}

const studentCounterStyle = {
  fontSize: 13,
  color: '#5f7b78',
}

const studentListStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 10,
}

const studentChipStyle = {
  borderRadius: 14,
  border: '1px solid #d9ece9',
  background: '#f8fcfb',
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
}

const studentChipNameStyle = {
  fontSize: 14,
  fontWeight: 700,
  color: '#103431',
}

const studentChipIdStyle = {
  fontSize: 12,
  color: '#6b7f7d',
}

const emptyStateStyle = {
  borderRadius: 16,
  padding: '18px 16px',
  background: '#f6fbfa',
  border: '1px dashed #c7ded9',
  color: '#5f7b78',
}

const infoStateStyle = {
  borderRadius: 16,
  padding: '18px 16px',
  background: '#eff6ff',
  border: '1px solid #bfdbfe',
  color: '#1d4ed8',
  lineHeight: 1.6,
}

const miniEmptyStateStyle = {
  borderRadius: 14,
  padding: '14px 12px',
  background: '#f8fafc',
  border: '1px dashed #cbd5e1',
  color: '#64748b',
  fontSize: 13,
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
