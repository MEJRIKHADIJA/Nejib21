import { useState, useEffect } from 'react'
import EvaluationForm from '../components/EvaluationForm'
import { useEvaluation } from '../hooks/useEvaluation'
import { useApp } from '../context/AppContext'
import { studentsApi } from '../api/client'
import StudentIdentityCard from '../components/StudentIdentityCard'
import { GS_FINAL_SPECIALIZATION_CONFIG } from '../constants/director'
import { ORIENTATION_SUBMISSION_STEPS } from '../constants/submissionProgress'
import { buildEvaluationStudentRoster } from '../utils/evaluationRoster'

const FIXED_CLASS = 'GS-FINALE'

export default function OrientationPage() {
  const [students, setStudents] = useState([])
  const [student, setStudent] = useState(null)
  const {
    evaluationResult,
    setEvaluationResult,
    recordOrientationRecommendation,
    orientationResultsByStudent,
    directorWorkspace,
    error,
    setError,
  } = useApp()
  const { submitIndividual, submitting, submissionProgress } = useEvaluation()

  // Auto-load GS-FINALE students on mount
  useEffect(() => {
    let cancelled = false

    studentsApi.getStudentsByClass(FIXED_CLASS)
      .then(r => {
        if (cancelled) return
        setStudents(
          buildEvaluationStudentRoster(
            FIXED_CLASS,
            r.data.students,
            directorWorkspace.assignedByClass
          )
        )
      })
      .catch(console.error)

    return () => {
      cancelled = true
    }
  }, [directorWorkspace.assignedByClass])

  const handleStudentSelect = (s) => {
    setStudent(s)
    setEvaluationResult(null)
    setError(null)
  }

  const handleScores = async (scores) => {
    const result = await submitIndividual(student.id, FIXED_CLASS, scores, {
      orientationOnly: true,
      progressSteps: ORIENTATION_SUBMISSION_STEPS,
    })
    if (result?.student && result?.specialization) {
      recordOrientationRecommendation(result.student, result.specialization)
    }
    return result
  }

  const activeResult = evaluationResult?.student?.id === student?.id ? evaluationResult : null
  const savedOrientation = student ? orientationResultsByStudent[student.id] : null
  const spec = activeResult?.specialization || (
    savedOrientation
      ? {
          recommended: savedOrientation.recommended,
          scores: savedOrientation.scores,
          report: savedOrientation.report,
        }
      : null
  )

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, alignItems: 'start' }}>
      {/* LEFT */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

        {/* Class badge — fixed, no selector */}
        <div style={{
          background: 'linear-gradient(135deg, #FAEEDA, #FDF0D5)',
          borderRadius: 12, padding: 20,
          boxShadow: '0 1px 6px rgba(0,0,0,0.08)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{
              background: '#BA7517', color: '#fff', borderRadius: 10,
              padding: '6px 14px', fontSize: 13, fontWeight: 700,
            }}>
              🎓 Grande Section — Niveau Final
            </div>
          </div>
          <p style={{ fontSize: 13, color: '#633806', marginBottom: 16, lineHeight: 1.5 }}>
            Sélectionnez un élève pour démarrer l'évaluation d'orientation.
            Le système analysera les 3 filières et recommandera la plus adaptée.
          </p>

          {/* Student picker — inline, no class dropdown */}
          <div>
            <label style={{ fontSize: 12, fontWeight: 700, color: '#633806', textTransform: 'uppercase', letterSpacing: 0.8, display: 'block', marginBottom: 8 }}>
              Choisir un élève
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {students.map(s => (
                <button
                  key={s.id}
                  onClick={() => handleStudentSelect(s)}
                  style={{
                    padding: '6px 14px', borderRadius: 20,
                    border: `2px solid ${student?.id === s.id ? '#BA7517' : '#e8c98a'}`,
                    background: student?.id === s.id ? '#BA7517' : '#fff',
                    color: student?.id === s.id ? '#fff' : '#633806',
                    fontSize: 13, fontWeight: 500, cursor: 'pointer',
                    transition: 'all 0.15s',
                  }}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        {student && (
          <div style={{
            background: '#fff', borderRadius: 12, padding: 20,
            boxShadow: '0 1px 6px rgba(0,0,0,0.08)',
          }}>
            <div style={{ marginBottom: 16 }}>
              <StudentIdentityCard
                student={student}
                classKey={FIXED_CLASS}
                title="Élève sélectionné"
                accent="#BA7517"
                surface="#FFF8EB"
              />
            </div>
            <h3 style={{ fontSize: 13, fontWeight: 700, color: '#BA7517', marginBottom: 14, textTransform: 'uppercase', letterSpacing: 0.8 }}>
              Grille d'évaluation — {student.name}
            </h3>
            <EvaluationForm
              key={student.id}
              classKey={FIXED_CLASS}
              student={student}
              onSubmit={handleScores}
              submitting={submitting}
              submissionProgress={submissionProgress}
            />
          </div>
        )}
      </div>

      {/* RIGHT — Results */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {error && !spec && !submitting && (
          <div style={{
            background: '#fff1f2', borderRadius: 12, padding: 22,
            boxShadow: '0 1px 6px rgba(0,0,0,0.07)',
            color: '#9f1239', border: '1px solid #fecdd3',
          }}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>
              Impossible d'afficher l'orientation
            </div>
            <p style={{ fontSize: 14, lineHeight: 1.7 }}>
              {error}
            </p>
          </div>
        )}

        {!spec && !error && (
          <div style={{
            background: '#fff', borderRadius: 12, padding: 40,
            boxShadow: '0 1px 6px rgba(0,0,0,0.07)',
            textAlign: 'center', color: '#aaa',
          }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>🎯</div>
            <p style={{ fontSize: 14 }}>
              La recommandation d'orientation apparaîtra ici après l'évaluation.
            </p>
          </div>
        )}

        {spec && (
          <>
            {/* Recommended specialization */}
            <div style={{
              background: GS_FINAL_SPECIALIZATION_CONFIG[spec.recommended]?.bg || '#fff',
              borderRadius: 14, padding: 28,
              boxShadow: '0 2px 12px rgba(0,0,0,0.1)',
              textAlign: 'center',
              borderTop: `5px solid ${GS_FINAL_SPECIALIZATION_CONFIG[spec.recommended]?.color}`,
            }}>
              <div style={{ fontSize: 52, marginBottom: 8 }}>
                {GS_FINAL_SPECIALIZATION_CONFIG[spec.recommended]?.emoji}
              </div>
              <div style={{ fontSize: 12, color: '#888', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>
                Filière recommandée
              </div>
              <h2 style={{ fontSize: 24, fontWeight: 800, color: GS_FINAL_SPECIALIZATION_CONFIG[spec.recommended]?.color }}>
                {spec.recommended}
              </h2>

              {/* Score comparison */}
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 20, flexWrap: 'wrap' }}>
                {Object.entries(spec.scores).sort((a, b) => b[1] - a[1]).map(([s, v]) => {
                  const isWinner = s === spec.recommended
                  const cfg = GS_FINAL_SPECIALIZATION_CONFIG[s] || {}
                  return (
                    <div key={s} style={{
                      background: isWinner ? cfg.color : '#f0f0f0',
                      color: isWinner ? '#fff' : '#555',
                      borderRadius: 10, padding: '12px 18px', minWidth: 110,
                      textAlign: 'center',
                      boxShadow: isWinner ? `0 4px 14px ${cfg.color}55` : 'none',
                      transform: isWinner ? 'scale(1.05)' : 'scale(1)',
                      transition: 'all 0.2s',
                    }}>
                      <div style={{ fontSize: 22, marginBottom: 2 }}>{cfg.emoji}</div>
                      <div style={{ fontSize: 22, fontWeight: 800 }}>{v.toFixed(2)}</div>
                      <div style={{ fontSize: 11, opacity: 0.85 }}>{s}</div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Score bars */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 20, boxShadow: '0 1px 6px rgba(0,0,0,0.08)' }}>
              <h3 style={{ fontSize: 13, fontWeight: 700, color: '#333', marginBottom: 14 }}>Comparaison des scores</h3>
              {Object.entries(spec.scores).map(([s, v]) => {
                const cfg = GS_FINAL_SPECIALIZATION_CONFIG[s] || {}
                return (
                  <div key={s} style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                      <span>{cfg.emoji} {s}</span>
                      <span style={{ fontWeight: 700, color: cfg.color }}>{v.toFixed(2)}/5</span>
                    </div>
                    <div style={{ background: '#eee', borderRadius: 4, height: 10 }}>
                      <div style={{
                        width: `${(v / 5) * 100}%`, height: '100%', borderRadius: 4,
                        background: cfg.color, transition: 'width 0.8s ease',
                      }} />
                    </div>
                  </div>
                )
              })}
            </div>

            {/* AI Report */}
            {spec.report && (
              <div style={{
                background: '#FAEEDA', borderRadius: 12, padding: 20,
                boxShadow: '0 1px 6px rgba(0,0,0,0.06)',
              }}>
                <h3 style={{ fontSize: 13, fontWeight: 700, color: '#412402', marginBottom: 10 }}>
                  🤖 Recommandation IA
                </h3>
                <p style={{ fontSize: 13, color: '#444', lineHeight: 1.8, whiteSpace: 'pre-line' }}>
                  {spec.report}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
