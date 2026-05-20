import { useEffect, useRef, useState } from 'react'
import { enseignantesApi, evalApi, studentsApi } from '../api/client'
import EvaluationForm from '../components/EvaluationForm'
import DirectorSummary from '../components/DirectorSummary'
import RadarChart from '../components/RadarChart'
import ReportViewer from '../components/ReportViewer'
import StudentIdentityCard from '../components/StudentIdentityCard'
import { useEvaluation } from '../hooks/useEvaluation'
import { useApp } from '../context/AppContext'
import { useProfile } from '../context/ProfileContext'
import StudentSelector from '../components/StudentSelector'
import { CLASS_SUBMISSION_STEPS } from '../constants/submissionProgress'
import { buildEvaluationStudentRoster } from '../utils/evaluationRoster'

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

function formatScore(value) {
  const numeric = Number(value || 0)
  return Number.isInteger(numeric) ? `${numeric}` : numeric.toFixed(1)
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

export default function ClassDashboardPage() {
  const [classKey, setClassKey] = useState(null)
  const [students, setStudents] = useState([])
  const [currentIdx, setCurrentIdx] = useState(0)
  const [allScores, setAllScores] = useState({})
  const [phase, setPhase] = useState('select') // select | evaluate | results
  const [expandedStudentId, setExpandedStudentId] = useState(null)
  const [studentDetailsById, setStudentDetailsById] = useState({})
  const [loadingDetailsById, setLoadingDetailsById] = useState({})
  const [detailErrorsById, setDetailErrorsById] = useState({})
  const [autoLoadingClass, setAutoLoadingClass] = useState(true)
  const [autoLoadingError, setAutoLoadingError] = useState('')
  const classSubmitLockRef = useRef(false)
  const { classResults, setClassResults, error, setError, directorWorkspace } = useApp()
  const { submitClass, submitting, submissionProgress } = useEvaluation()
  const { profile } = useProfile()

  const loadClassStudents = async (ck) => {
    setError(null)
    setAutoLoadingError('')
    setClassResults(null)
    setExpandedStudentId(null)
    setStudentDetailsById({})
    setLoadingDetailsById({})
    setDetailErrorsById({})
    setClassKey(ck)
    const res = await studentsApi.getStudentsByClass(ck)
    setStudents(
      buildEvaluationStudentRoster(
        ck,
        res.data.students || [],
        directorWorkspace.assignedByClass
      )
    )
    setCurrentIdx(0)
    setAllScores({})
    setPhase('evaluate')
    classSubmitLockRef.current = false
  }

  const handleClassSelect = async (ck) => {
    await loadClassStudents(ck)
  }

  useEffect(() => {
    let cancelled = false

    async function loadTeacherClass() {
      if (profile?.role !== 'ENSEIGNANTE' || !profile?.userId) {
        setAutoLoadingClass(false)
        return
      }

      setAutoLoadingClass(true)
      setAutoLoadingError('')

      try {
        const teacherResponse = await enseignantesApi.getById(profile.userId)
        const teacherClassKey = getTeacherClassKey(teacherResponse.data)

        if (!teacherClassKey) {
          throw new Error("Classe introuvable pour cette enseignante.")
        }

        if (cancelled) return
        await loadClassStudents(teacherClassKey)
      } catch (loadError) {
        if (cancelled) return
        setAutoLoadingError(
          loadError.response?.data?.detail ||
          "Impossible de charger automatiquement la classe liée à votre profil."
        )
      } finally {
        if (!cancelled) {
          setAutoLoadingClass(false)
        }
      }
    }

    if (phase === 'select') {
      loadTeacherClass()
    }

    return () => {
      cancelled = true
    }
  }, [phase, profile?.role, profile?.userId])

  const handleStudentScores = async (scores) => {
    const student = students[currentIdx]
    const updated = { ...allScores, [student.id]: scores }
    setAllScores(updated)

    if (currentIdx + 1 < students.length) {
      setCurrentIdx(currentIdx + 1)
      return { advanced: true }
    } else {
      if (classSubmitLockRef.current) {
        return false
      }
      classSubmitLockRef.current = true

      // All students scored — submit
      const evaluations = students.map(s => ({
        student_id: s.id,
        class_key: classKey,
        scores: updated[s.id] || {},
      }))
      const result = await submitClass(classKey, evaluations, {
        progressSteps: CLASS_SUBMISSION_STEPS,
      })
      if (result) {
        setExpandedStudentId(null)
        setPhase('results')
      } else {
        classSubmitLockRef.current = false
      }
      return result
    }
  }

  const handleToggleDetails = async (studentResult) => {
    const studentId = studentResult.student.id
    const isExpanded = expandedStudentId === studentId

    setExpandedStudentId(isExpanded ? null : studentId)
    if (isExpanded || studentDetailsById[studentId] || loadingDetailsById[studentId]) {
      return
    }

    setLoadingDetailsById(prev => ({ ...prev, [studentId]: true }))
    setDetailErrorsById(prev => ({ ...prev, [studentId]: null }))

    try {
      const res = await evalApi.evaluateIndividual({
        student_id: studentId,
        class_key: classKey,
        scores: studentResult.scores,
        persist: false,
      })

      setStudentDetailsById(prev => ({
        ...prev,
        [studentId]: res.data,
      }))
    } catch (detailError) {
      setDetailErrorsById(prev => ({
        ...prev,
        [studentId]: detailError.response?.data?.detail || "Impossible de charger les détails de l'élève.",
      }))
    } finally {
      setLoadingDetailsById(prev => ({ ...prev, [studentId]: false }))
    }
  }

  return (
    <div>
      {phase === 'select' && (
        <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 6px rgba(0,0,0,0.08)' }}>
          <h2 style={{ fontSize: 16, marginBottom: 16, color: '#534AB7' }}>
            {autoLoadingClass ? 'Chargement de votre classe' : 'Sélectionner la classe à évaluer'}
          </h2>

          {autoLoadingClass ? (
            <div style={{
              background: '#F8FAFC',
              borderRadius: 12,
              padding: 18,
              color: '#607180',
              fontSize: 14,
              lineHeight: 1.7,
            }}>
              Chargement automatique de la liste des élèves pour {profile?.niveauNom || 'votre niveau'}...
            </div>
          ) : (
            <>
              {autoLoadingError && (
                <div style={{
                  marginBottom: 16,
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: 10,
                  padding: '12px 14px',
                  fontSize: 13,
                  color: '#991B1B',
                  lineHeight: 1.6,
                }}>
                  ⚠ {autoLoadingError}
                </div>
              )}

              <StudentSelector onClassSelect={handleClassSelect} onStudentSelect={() => {}} />
            </>
          )}
        </div>
      )}

      {phase === 'evaluate' && students.length === 0 && (
        <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 6px rgba(0,0,0,0.08)' }}>
          <div style={{
            background: '#F8FAFC',
            borderRadius: 12,
            padding: 18,
            color: '#607180',
            fontSize: 14,
            lineHeight: 1.7,
          }}>
            Aucun élève n'a été trouvé pour la classe {classKey}.
          </div>
        </div>
      )}

      {phase === 'evaluate' && students[currentIdx] && (
        <div style={{ background: '#fff', borderRadius: 12, padding: 24, boxShadow: '0 1px 6px rgba(0,0,0,0.08)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h2 style={{ fontSize: 16, color: '#534AB7' }}>
              Élève {currentIdx + 1} / {students.length} — {students[currentIdx].name}
            </h2>
            <span style={{
              background: '#EEEDFE', color: '#534AB7', borderRadius: 20,
              padding: '4px 12px', fontSize: 12, fontWeight: 600,
            }}>
              {classKey}
            </span>
          </div>

          <div style={{ marginBottom: 18 }}>
            <StudentIdentityCard
              student={students[currentIdx]}
              classKey={classKey}
              title="Élève en cours d’évaluation"
              accent="#534AB7"
              surface="#F5F3FF"
            />
          </div>

          <div style={{
            background: '#eee', borderRadius: 4, height: 6, marginBottom: 20,
          }}>
            <div style={{
              width: `${((currentIdx) / students.length) * 100}%`,
              height: '100%', background: '#534AB7', borderRadius: 4,
              transition: 'width 0.4s',
            }} />
          </div>

          <EvaluationForm
            key={`${classKey}-${students[currentIdx].id}`}
            classKey={classKey}
            student={students[currentIdx]}
            onSubmit={handleStudentScores}
            submitting={submitting}
            submissionProgress={submissionProgress}
          />

          {error && (
            <div style={{
              marginTop: 16,
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              borderRadius: 10,
              padding: '12px 14px',
              fontSize: 13,
              color: '#991B1B',
              lineHeight: 1.6,
            }}>
              ⚠ {error}
            </div>
          )}
        </div>
      )}

      {phase === 'results' && classResults && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <DirectorSummary
            classKey={classKey}
            summary={classResults.director_summary}
            classAverage={classResults.class_average}
            rankedStudents={classResults.ranked_students}
          />

          <div style={{ background: '#fff', borderRadius: 12, padding: 20, boxShadow: '0 1px 6px rgba(0,0,0,0.08)' }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 16, color: '#333' }}>
              Résultats des élèves
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {classResults.ranked_students.map(r => {
                const isExpanded = expandedStudentId === r.student.id
                const passed = r.result.promotion_eligible
                const scoreColor = r.result.percentage >= 70 ? '#1D9E75' : r.result.percentage >= 50 ? '#EF9F27' : '#E24B4A'
                const detailData = studentDetailsById[r.student.id]
                const detailError = detailErrorsById[r.student.id]
                const isLoadingDetails = !!loadingDetailsById[r.student.id]

                return (
                  <div key={r.student.id} style={{
                    border: '1px solid #ECEAFB',
                    borderRadius: 14,
                    overflow: 'hidden',
                    background: '#FCFCFF',
                  }}>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: 16,
                      flexWrap: 'wrap',
                    }}>
                      <span style={{
                        width: 32, height: 32, borderRadius: '50%',
                        background: r.rank <= 3 ? '#534AB7' : '#EDEBFF',
                        color: r.rank <= 3 ? '#fff' : '#534AB7',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 12, fontWeight: 700, flexShrink: 0,
                      }}>
                        {r.rank}
                      </span>

                      <div style={{ flex: 1, minWidth: 180 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: '#1a1640' }}>
                          {r.student.name}
                        </div>
                        <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>
                          Score obtenu : {formatScore(r.result.total_score)} / {formatScore(r.result.required_score)} requis
                        </div>
                      </div>

                      <div style={{
                        fontSize: 14, fontWeight: 700, color: scoreColor,
                        minWidth: 76, textAlign: 'right',
                      }}>
                        {r.result.percentage.toFixed(1)}%
                      </div>

                      <span style={{
                        fontSize: 11,
                        borderRadius: 999,
                        padding: '6px 10px',
                        fontWeight: 700,
                        background: passed ? '#EAF3DE' : '#FEF2F2',
                        color: passed ? '#27500A' : '#B42318',
                      }}>
                        {passed ? 'Seuil dépassé' : 'Sous le seuil'}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleToggleDetails(r)}
                        style={{
                          border: 'none',
                          borderRadius: 10,
                          padding: '10px 14px',
                          background: isExpanded ? '#1a1640' : '#534AB7',
                          color: '#fff',
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {isExpanded ? 'Masquer les détails' : 'Plus de détails'}
                      </button>
                    </div>

                    {isExpanded && (
                      <div style={{
                        borderTop: '1px solid #ECEAFB',
                        padding: 16,
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                        gap: 16,
                        background: '#fff',
                      }}>
                        <RadarChart
                          categories={detailData?.radar?.categories || r.radar?.categories}
                          studentScores={detailData?.radar?.student_scores || r.radar?.student_scores}
                          maxScores={detailData?.radar?.max_scores || r.radar?.max_scores}
                          studentName={detailData?.student?.name || r.student?.name}
                        />

                        {isLoadingDetails ? (
                          <div style={{
                            background: '#fff',
                            borderRadius: 16,
                            border: '1px solid #EEEDFE',
                            boxShadow: '0 2px 16px rgba(83,74,183,0.10)',
                            padding: 28,
                            color: '#666',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            minHeight: 220,
                            textAlign: 'center',
                            lineHeight: 1.7,
                          }}>
                            Chargement des détails pédagogiques de l'élève...
                          </div>
                        ) : detailError ? (
                          <div style={{
                            background: '#FEF2F2',
                            borderRadius: 16,
                            border: '1px solid #FECACA',
                            padding: 20,
                            color: '#991B1B',
                            minHeight: 220,
                            lineHeight: 1.7,
                          }}>
                            ⚠ {detailError}
                          </div>
                        ) : (
                          <ReportViewer
                            result={detailData?.result || r.result}
                            aiReport={detailData?.ai_report}
                            chartExplanation={detailData?.chart_explanation}
                            student={detailData?.student || r.student}
                            promotionEligible={detailData?.promotion_eligible ?? r.result?.promotion_eligible}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
