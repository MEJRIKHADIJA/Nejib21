import { useEffect, useMemo, useState } from 'react'
import { enseignantesApi, studentsApi } from '../api/client'
import { getClassLabel } from '../constants/director'
import { useProfile } from '../context/ProfileContext'

const CLASS_KEY_BY_NIVEAU_ID = {
  niveau_1: 'PS-1',
  niveau_2: 'PS-2',
  niveau_3: 'PS-3',
  niveau_4: 'MS-1',
  niveau_5: 'MS-2',
  niveau_6: 'MS-3',
  niveau_7: 'GS-1',
  niveau_8: 'GS-FINALE',
}

function getTeacherClassKey(teacher) {
  if (!teacher) return ''
  return (
    teacher.classKey ||
    CLASS_KEY_BY_NIVEAU_ID[teacher.niveauId] ||
    CLASS_KEY_BY_NIVEAU_ID[teacher.niveau?.id] ||
    ''
  )
}

export default function StudentDirectoryPage() {
  const { profile } = useProfile()
  const isTeacher = profile.role === 'ENSEIGNANTE'
  const directionLabel = profile.roleVariant === 'directrice' ? 'Directrice' : 'Présidente'

  const [classes, setClasses] = useState([])
  const [selectedClass, setSelectedClass] = useState('')
  const [students, setStudents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [expandedStudentId, setExpandedStudentId] = useState('')
  const [uploadingKey, setUploadingKey] = useState('')

  useEffect(() => {
    let cancelled = false

    async function loadContext() {
      setLoading(true)
      setError('')

      try {
        if (isTeacher) {
          const teacherResponse = await enseignantesApi.getById(profile.userId)
          const teacherClassKey = getTeacherClassKey(teacherResponse.data)

          if (!teacherClassKey) {
            throw new Error("Classe introuvable pour cette enseignante.")
          }

          if (cancelled) return
          setClasses([teacherClassKey])
          setSelectedClass(teacherClassKey)
          return
        }

        const response = await studentsApi.getClasses()
        if (cancelled) return
        const classKeys = response.data.classes || []
        setClasses(classKeys)
        setSelectedClass(classKeys[0] || '')
      } catch (loadError) {
        if (cancelled) return
        setError(
          loadError.response?.data?.detail || "Impossible de charger la liste des classes."
        )
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadContext()

    return () => {
      cancelled = true
    }
  }, [isTeacher, profile.userId])

  useEffect(() => {
    if (!selectedClass) {
      setStudents([])
      return
    }

    let cancelled = false

    async function loadStudents() {
      setLoading(true)
      setError('')
      setNotice('')

      try {
        const response = await studentsApi.getStudentsByClass(selectedClass)
        if (cancelled) return
        setStudents(response.data.students || [])
      } catch (loadError) {
        if (cancelled) return
        setError(
          loadError.response?.data?.detail || "Impossible de charger les élèves de cette classe."
        )
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadStudents()

    return () => {
      cancelled = true
    }
  }, [selectedClass])

  const roleBadge = useMemo(() => {
    if (isTeacher) return 'Enseignante'
    return directionLabel
  }, [directionLabel, isTeacher])

  const updateStudentInList = (updatedStudent) => {
    setStudents(prev => prev.map(student => (
      student.id === updatedStudent.id ? updatedStudent : student
    )))
  }

  const handleUploadPhoto = async (student, file) => {
    if (!file) return

    const uploadKey = `photo:${student.id}`
    setUploadingKey(uploadKey)
    setNotice('')
    setError('')

    try {
      const response = await studentsApi.uploadPhoto(student.id, file)
      updateStudentInList(response.data.student)
      setNotice(`Photo enregistrée pour ${response.data.student.name}.`)
    } catch (uploadError) {
      setError(
        uploadError.response?.data?.detail || "Impossible d'importer la photo de cet enfant."
      )
    } finally {
      setUploadingKey('')
    }
  }

  const handleUploadFiche = async (student, file) => {
    if (!file) return

    const uploadKey = `fiche:${student.id}`
    setUploadingKey(uploadKey)
    setNotice('')
    setError('')

    try {
      const response = await studentsApi.uploadFiche(student.id, file)
      updateStudentInList(response.data.student)
      setNotice(`Fiche enregistrée pour ${response.data.student.name}.`)
    } catch (uploadError) {
      setError(
        uploadError.response?.data?.detail || "Impossible d'importer la fiche de cet enfant."
      )
    } finally {
      setUploadingKey('')
    }
  }

  const handleDeleteFiche = async (student) => {
    const actionKey = `delete-fiche:${student.id}`
    setUploadingKey(actionKey)
    setNotice('')
    setError('')

    try {
      const response = await studentsApi.deleteFiche(student.id)
      updateStudentInList(response.data.student)
      setNotice(`Fiche supprimée pour ${response.data.student.name}.`)
    } catch (deleteError) {
      setError(
        deleteError.response?.data?.detail || "Impossible de supprimer la fiche de cet enfant."
      )
    } finally {
      setUploadingKey('')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <section style={heroStyle}>
        <span style={heroBadgeStyle}>{roleBadge}</span>
        <h1 style={heroTitleStyle}>Liste des élèves par classe</h1>
        <p style={heroTextStyle}>
          Consultez les élèves de chaque classe, ouvrez leur fiche, importez le document de l’enfant
          et ajoutez sa photo pour la retrouver pendant les évaluations.
        </p>
      </section>

      {error && (
        <section style={errorNoticeStyle}>{error}</section>
      )}

      {notice && (
        <section style={successNoticeStyle}>{notice}</section>
      )}

      <section style={panelStyle}>
        <div style={panelHeaderStyle}>
          <div>
            <div style={sectionTagStyle}>Classes</div>
            <h2 style={panelTitleStyle}>Choisir une classe</h2>
            <p style={panelSubStyle}>
              {isTeacher
                ? 'Votre classe est chargée automatiquement.'
                : 'Sélectionnez une classe pour afficher ses élèves et gérer leurs fiches.'}
            </p>
          </div>
        </div>

        {loading && classes.length === 0 ? (
          <div style={emptyStateStyle}>Chargement des classes...</div>
        ) : (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {classes.map(classKey => {
              const active = selectedClass === classKey
              return (
                <button
                  key={classKey}
                  type="button"
                  onClick={() => setSelectedClass(classKey)}
                  style={{
                    borderRadius: 999,
                    border: `1px solid ${active ? '#60A5FA' : '#D7E2E8'}`,
                    padding: '9px 14px',
                    background: active ? '#EFF6FF' : '#FFFFFF',
                    color: active ? '#1D4ED8' : '#163A37',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {getClassLabel(classKey)}
                </button>
              )
            })}
          </div>
        )}
      </section>

      <section style={panelStyle}>
        <div style={panelHeaderStyle}>
          <div>
            <div style={sectionTagStyle}>Élèves</div>
            <h2 style={panelTitleStyle}>
              {selectedClass ? getClassLabel(selectedClass) : 'Élèves'}
            </h2>
            <p style={panelSubStyle}>
              Cliquez sur <strong>Fiche</strong> pour importer le document de l’enfant et sa photo.
            </p>
          </div>
        </div>

        {loading ? (
          <div style={emptyStateStyle}>Chargement des élèves...</div>
        ) : students.length === 0 ? (
          <div style={emptyStateStyle}>Aucun élève trouvé pour cette classe.</div>
        ) : (
          <div style={studentGridStyle}>
            {students.map(student => {
              const expanded = expandedStudentId === student.id
              return (
                <div key={student.id} style={studentCardStyle}>
                  <div style={studentHeaderStyle}>
                    <div style={avatarStyle}>
                      {student.photoUrl ? (
                        <img
                          src={student.photoUrl}
                          alt={student.name}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <span style={{ fontSize: 28 }}>🧒</span>
                      )}
                    </div>

                    <div style={{ flex: 1, minWidth: 180 }}>
                      <div style={studentNameStyle}>{student.name}</div>
                      <div style={studentMetaStyle}>Classe : {getClassLabel(selectedClass)}</div>
                      <div style={studentMetaStyle}>
                        {student.ficheFileName ? `Fiche : ${student.ficheFileName}` : 'Aucune fiche importée'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedStudentId(expanded ? '' : student.id)}
                      style={ficheButtonStyle}
                    >
                      {expanded ? 'Fermer la fiche' : 'Fiche'}
                    </button>
                  </div>

                  {expanded && (
                    <div style={studentPanelStyle}>
                      <div style={uploadSectionStyle}>
                        <div>
                          <div style={uploadTitleStyle}>Photo de l’enfant</div>
                          <div style={uploadMetaStyle}>
                            Ajoutez une photo pour l’afficher lors des évaluations.
                          </div>
                        </div>

                        <label style={uploadLabelStyle}>
                          <input
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={(event) => {
                              const [file] = event.target.files || []
                              handleUploadPhoto(student, file)
                              event.target.value = ''
                            }}
                          />
                          {uploadingKey === `photo:${student.id}` ? 'Import en cours...' : 'Ajouter la photo'}
                        </label>
                      </div>

                      <div style={uploadSectionStyle}>
                        <div>
                          <div style={uploadTitleStyle}>Document fiche enfant</div>
                          <div style={uploadMetaStyle}>
                            Importez la fiche de l’enfant en PDF, Word ou image.
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                          <label style={uploadLabelStyle}>
                            <input
                              type="file"
                              accept=".pdf,.doc,.docx,image/*"
                              style={{ display: 'none' }}
                              onChange={(event) => {
                                const [file] = event.target.files || []
                                handleUploadFiche(student, file)
                                event.target.value = ''
                              }}
                            />
                            {uploadingKey === `fiche:${student.id}` ? 'Import en cours...' : 'Importer la fiche'}
                          </label>

                          {student.ficheUrl && (
                            <>
                              <a
                                href={student.ficheUrl}
                                target="_blank"
                                rel="noreferrer"
                                style={openFicheLinkStyle}
                              >
                                Voir la fiche
                              </a>

                              <button
                                type="button"
                                onClick={() => handleDeleteFiche(student)}
                                disabled={uploadingKey === `delete-fiche:${student.id}`}
                                style={{
                                  ...deleteFicheButtonStyle,
                                  opacity: uploadingKey === `delete-fiche:${student.id}` ? 0.7 : 1,
                                  cursor: uploadingKey === `delete-fiche:${student.id}` ? 'wait' : 'pointer',
                                }}
                              >
                                {uploadingKey === `delete-fiche:${student.id}`
                                  ? 'Suppression...'
                                  : 'Supprimer la fiche'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

const heroStyle = {
  background: 'linear-gradient(135deg, #16324A 0%, #1F4E6D 55%, #2F6B5F 100%)',
  borderRadius: 24,
  padding: '34px 30px',
  color: '#fff',
  boxShadow: '0 16px 36px rgba(31,78,109,0.22)',
}

const heroBadgeStyle = {
  display: 'inline-flex',
  padding: '5px 12px',
  borderRadius: 999,
  background: 'rgba(255,255,255,0.12)',
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: 0.5,
  textTransform: 'uppercase',
  marginBottom: 14,
}

const heroTitleStyle = {
  margin: 0,
  fontSize: 34,
  fontWeight: 900,
}

const heroTextStyle = {
  margin: '14px 0 0',
  maxWidth: 760,
  lineHeight: 1.7,
  color: 'rgba(255,255,255,0.84)',
  fontSize: 15,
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

const studentGridStyle = {
  display: 'grid',
  gap: 16,
}

const studentCardStyle = {
  borderRadius: 18,
  border: '1px solid #d9ece9',
  background: '#f8fcfb',
  overflow: 'hidden',
}

const studentHeaderStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 16,
  padding: 18,
  flexWrap: 'wrap',
}

const avatarStyle = {
  width: 84,
  height: 84,
  borderRadius: 20,
  overflow: 'hidden',
  background: '#fff',
  border: '1px solid #d7e8e5',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 8px 18px rgba(15,23,42,0.06)',
}

const studentNameStyle = {
  fontSize: 18,
  fontWeight: 800,
  color: '#113936',
}

const studentMetaStyle = {
  marginTop: 4,
  fontSize: 13,
  color: '#6b7f7d',
  lineHeight: 1.5,
}

const ficheButtonStyle = {
  border: 'none',
  borderRadius: 12,
  padding: '11px 16px',
  background: '#0f766e',
  color: '#fff',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
}

const studentPanelStyle = {
  borderTop: '1px solid #d9ece9',
  background: '#fff',
  padding: 18,
  display: 'grid',
  gap: 14,
}

const uploadSectionStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 14,
  flexWrap: 'wrap',
  padding: 16,
  borderRadius: 16,
  background: '#f8fcfb',
  border: '1px solid #e1efec',
}

const uploadTitleStyle = {
  fontSize: 15,
  fontWeight: 700,
  color: '#163A37',
}

const uploadMetaStyle = {
  fontSize: 13,
  color: '#687b79',
  marginTop: 4,
  lineHeight: 1.5,
}

const uploadLabelStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 12,
  padding: '11px 16px',
  background: '#16324A',
  color: '#fff',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
}

const openFicheLinkStyle = {
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 12,
  padding: '11px 16px',
  background: '#F0FDFA',
  color: '#0f766e',
  border: '1px solid #99F6E4',
  fontSize: 13,
  fontWeight: 700,
}

const deleteFicheButtonStyle = {
  border: '1px solid #fecaca',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 12,
  padding: '11px 16px',
  background: '#fff5f5',
  color: '#b91c1c',
  fontSize: 13,
  fontWeight: 700,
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
