import { useState } from 'react'
import { evalApi } from '../api/client'
import StudentHistoryPanel from '../components/StudentHistoryPanel'
import StudentSelector from '../components/StudentSelector'

export default function TeacherHistoryPage() {
  const [classKey, setClassKey] = useState('')
  const [student, setStudent] = useState(null)
  const [historyEntries, setHistoryEntries] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')

  const handleClassSelect = (selectedClassKey) => {
    setClassKey(selectedClassKey)
    setStudent(null)
    setHistoryEntries([])
    setHistoryError('')
  }

  const handleStudentSelect = async (selectedStudent) => {
    setStudent(selectedStudent)
    await loadHistory(selectedStudent.id)
  }

  const loadHistory = async (studentId = student?.id) => {
    if (!studentId) return

    setHistoryLoading(true)
    setHistoryError('')
    try {
      const response = await evalApi.getStudentHistory(studentId, 20)
      setHistoryEntries(response.data.history || [])
    } catch (error) {
      setHistoryError(
        error.response?.data?.detail ||
        "Impossible de charger l'historique de cet élève."
      )
    } finally {
      setHistoryLoading(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <section style={{
        background: 'linear-gradient(135deg, #16324A 0%, #1F4E6D 55%, #2F6B5F 100%)',
        borderRadius: 24,
        padding: '34px 30px',
        color: '#fff',
        boxShadow: '0 16px 36px rgba(31,78,109,0.22)',
      }}>
        <div style={{
          display: 'inline-flex',
          padding: '5px 12px',
          borderRadius: 999,
          background: 'rgba(255,255,255,0.12)',
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: 0.5,
          textTransform: 'uppercase',
          marginBottom: 14,
        }}>
          Historique enseignante
        </div>
        <h1 style={{ margin: 0, fontSize: 34, fontWeight: 900 }}>
          Anciennes évaluations des élèves
        </h1>
        <p style={{
          margin: '14px 0 0',
          maxWidth: 760,
          lineHeight: 1.7,
          color: 'rgba(255,255,255,0.84)',
          fontSize: 15,
        }}>
          Sélectionnez une classe puis un élève pour retrouver les résultats enregistrés, les rapports précédents et la date de chaque évaluation.
        </p>
      </section>

      <section style={{
        background: '#fff',
        borderRadius: 16,
        padding: 22,
        boxShadow: '0 4px 18px rgba(15,23,42,0.06)',
        border: '1px solid #E6EEF3',
      }}>
        <h2 style={{
          margin: '0 0 16px',
          fontSize: 16,
          fontWeight: 800,
          color: '#1a1640',
        }}>
          Choisir l'élève
        </h2>

        <StudentSelector
          onClassSelect={handleClassSelect}
          onStudentSelect={handleStudentSelect}
        />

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
              <div style={{ fontSize: 13, fontWeight: 700, color: '#1F2937' }}>
                {student.name}
              </div>
              <div style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>
                Classe : {classKey}
              </div>
            </div>

            <button
              type="button"
              onClick={() => loadHistory()}
              disabled={historyLoading}
              style={{
                border: '1px solid #D6E3EA',
                borderRadius: 10,
                padding: '10px 14px',
                background: historyLoading ? '#F7FAFC' : '#F0F7FA',
                color: '#1F4E6D',
                fontSize: 13,
                fontWeight: 700,
                cursor: historyLoading ? 'wait' : 'pointer',
              }}
            >
              {historyLoading ? 'Chargement...' : 'Actualiser l’historique'}
            </button>
          </div>
        )}
      </section>

      {student ? (
        <StudentHistoryPanel
          student={student}
          history={historyEntries}
          loading={historyLoading}
          error={historyError}
          onRefresh={() => loadHistory()}
        />
      ) : (
        <section style={{
          background: '#fff',
          borderRadius: 16,
          padding: 28,
          boxShadow: '0 4px 18px rgba(15,23,42,0.06)',
          border: '1px dashed #D6E3EA',
          color: '#6B7280',
          textAlign: 'center',
          lineHeight: 1.7,
        }}>
          Sélectionnez un élève pour afficher son historique d'évaluations.
        </section>
      )}
    </div>
  )
}
