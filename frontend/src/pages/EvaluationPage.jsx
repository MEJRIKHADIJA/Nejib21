import { useEffect, useState } from 'react'
import StudentSelector from '../components/StudentSelector'
import EvaluationForm from '../components/EvaluationForm'
import RadarChart from '../components/RadarChart'
import ReportViewer from '../components/ReportViewer'
import AIChat from '../components/AIChat'
import StudentHistoryPanel from '../components/StudentHistoryPanel'
import StudentIdentityCard from '../components/StudentIdentityCard'
import { useEvaluation } from '../hooks/useEvaluation'
import { useApp } from '../context/AppContext'
import { useProfile } from '../context/ProfileContext'
import { enseignantesApi, evalApi } from '../api/client'
import { INDIVIDUAL_SUBMISSION_STEPS } from '../constants/submissionProgress'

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

export default function EvaluationPage() {
  const [classKey, setClassKey]   = useState(null)
  const [student, setStudent]     = useState(null)
  const [teacherClassKey, setTeacherClassKey] = useState('')
  const [autoLoadingClass, setAutoLoadingClass] = useState(true)
  const [autoLoadingError, setAutoLoadingError] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyEntries, setHistoryEntries] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const { evaluationResult, setEvaluationResult, error, setError } = useApp()
  const { submitIndividual, submitting, submissionProgress } = useEvaluation()
  const { profile } = useProfile()

  const resetHistory = () => {
    setHistoryOpen(false)
    setHistoryEntries([])
    setHistoryLoading(false)
    setHistoryError('')
  }

  const handleClassSelect = (ck) => {
    setClassKey(ck)
    setStudent(null)
    setEvaluationResult(null)
    setError(null)
    resetHistory()
  }

  const handleStudentSelect = (s) => {
    setStudent(s)
    setEvaluationResult(null)
    setError(null)
    resetHistory()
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
        const resolvedClassKey = getTeacherClassKey(teacherResponse.data)

        if (!resolvedClassKey) {
          throw new Error("Classe introuvable pour cette enseignante.")
        }

        if (cancelled) return
        setTeacherClassKey(resolvedClassKey)
      } catch (loadError) {
        if (cancelled) return
        setTeacherClassKey('')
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

    loadTeacherClass()

    return () => {
      cancelled = true
    }
  }, [profile?.role, profile?.userId])

  const handleScores = async (scores) => {
    const result = await submitIndividual(student.id, classKey, scores, {
      progressSteps: INDIVIDUAL_SUBMISSION_STEPS,
    })
    if (result && historyOpen) {
      await loadHistory()
    }
    return result
  }

  const loadHistory = async ({ openPanel = false } = {}) => {
    if (!student?.id) return
    if (openPanel) setHistoryOpen(true)

    setHistoryLoading(true)
    setHistoryError('')
    try {
      const res = await evalApi.getStudentHistory(student.id, 20)
      setHistoryEntries(res.data.history || [])
    } catch (historyRequestError) {
      setHistoryError(
        historyRequestError.response?.data?.detail ||
        "Impossible de charger l'historique de cet élève."
      )
    } finally {
      setHistoryLoading(false)
    }
  }

  const handleToggleHistory = async () => {
    if (!student?.id) return

    const nextOpen = !historyOpen
    setHistoryOpen(nextOpen)
    if (nextOpen && historyEntries.length === 0 && !historyLoading) {
      await loadHistory()
    }
  }

  const radar = evaluationResult?.radar

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, alignItems: 'start' }}>

      {/* LEFT */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <Card title="1. Sélection de l'élève">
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

              <StudentSelector
                onStudentSelect={handleStudentSelect}
                onClassSelect={handleClassSelect}
                fixedClassKey={teacherClassKey}
                fixedClassLabel={profile?.niveauNom}
              />
            </>
          )}

          {student && (
            <div style={{
              marginTop: 16,
              paddingTop: 16,
              borderTop: '1px solid #EEF2F6',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#1a1640' }}>
                  {student.name}
                </div>
                <div style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>
                  Classe : {classKey}
                </div>
              </div>

              <button
                type="button"
                onClick={handleToggleHistory}
                style={{
                  border: '1px solid #D6E3EA',
                  borderRadius: 10,
                  padding: '10px 14px',
                  background: historyOpen ? '#1F4E6D' : '#F0F7FA',
                  color: historyOpen ? '#fff' : '#1F4E6D',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {historyOpen ? 'Masquer l’historique' : 'Voir l’historique'}
              </button>
            </div>
          )}
        </Card>

        {classKey && student && (
          <Card title={`2. Évaluation — ${student.name}`}>
            <div style={{ marginBottom: 16 }}>
              <StudentIdentityCard
                student={student}
                classKey={classKey}
                title="Élève sélectionné"
                accent="#1F4E6D"
                surface="#F0F7FA"
              />
            </div>
            <EvaluationForm
              key={`${classKey}-${student.id}`}
              classKey={classKey}
              student={student}
              onSubmit={handleScores}
              submitting={submitting}
              submissionProgress={submissionProgress}
            />
          </Card>
        )}
      </div>

      {/* RIGHT */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {error && !evaluationResult && (
          <div style={{
            background: '#fff1f2',
            borderRadius: 14, padding: 20,
            boxShadow: '0 1px 6px rgba(0,0,0,0.07)',
            color: '#9f1239',
            border: '1px solid #fecdd3',
            lineHeight: 1.7,
            fontSize: 14,
          }}>
            ⚠ {error}
          </div>
        )}

        {evaluationResult ? (
          <>
            {radar && (
              <RadarChart
                categories={radar.categories}
                studentScores={radar.student_scores}
                maxScores={radar.max_scores}
                studentName={evaluationResult.student?.name}
              />
            )}
            <ReportViewer
              result={evaluationResult.result}
              aiReport={evaluationResult.ai_report}
              chartExplanation={evaluationResult.chart_explanation}
              student={evaluationResult.student}
              promotionEligible={evaluationResult.promotion_eligible}
            />
          </>
        ) : (
          !error && (
          <div style={{
            background: '#fff', borderRadius: 14, padding: 40,
            boxShadow: '0 1px 6px rgba(0,0,0,0.07)',
            textAlign: 'center', color: '#ccc',
            border: '1.5px dashed #EEEDFE',
          }}>
            <div style={{ fontSize: 52, marginBottom: 12 }}>📊</div>
            <p style={{ fontSize: 14, color: '#aaa', lineHeight: 1.6 }}>
              Le graphique radar et le rapport<br />
              apparaîtront ici après l'évaluation.
            </p>
          </div>
          )
        )}

        {historyOpen && student && (
          <StudentHistoryPanel
            student={student}
            history={historyEntries}
            loading={historyLoading}
            error={historyError}
            onRefresh={() => loadHistory()}
          />
        )}

        <AIChat
          context={evaluationResult
            ? `Élève: ${evaluationResult.student?.name}, Score: ${evaluationResult.result?.percentage?.toFixed(1)}%, Classe: ${classKey}`
            : ''}
        />
      </div>
    </div>
  )
}

function Card({ title, children }) {
  return (
    <div style={{
      background: '#fff', borderRadius: 14, padding: 20,
      boxShadow: '0 2px 12px rgba(83,74,183,0.08)',
      border: '1px solid #EEEDFE',
    }}>
      <h2 style={{
        fontSize: 11, fontWeight: 700, color: '#534AB7',
        marginBottom: 16, textTransform: 'uppercase', letterSpacing: 1,
      }}>
        {title}
      </h2>
      {children}
    </div>
  )
}
