import { useEffect, useState } from 'react'
import { evalApi } from '../api/client'
import { DIRECTOR_CLASS_FLOW, getClassLabel } from '../constants/director'

const EMPTY_NEW_CRITERION = {
  criterion: '',
  category: '',
  targetScore: 3,
}

export default function DirectorCriteriaPage() {
  const [selectedClass, setSelectedClass] = useState(DIRECTOR_CLASS_FLOW[0] || '')
  const [criteria, setCriteria] = useState([])
  const [savedCriteria, setSavedCriteria] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [activeAction, setActiveAction] = useState('')
  const [newCriterion, setNewCriterion] = useState(EMPTY_NEW_CRITERION)

  async function loadCriteria(classKey) {
    if (!classKey) return

    setLoading(true)
    setError('')
    setNotice('')

    try {
      const response = await evalApi.getCriteria(classKey)
      const nextCriteria = response.data.criteria || []
      syncCriteria(nextCriteria)
      setNewCriterion({
        ...EMPTY_NEW_CRITERION,
        category: nextCriteria[0]?.category || 'Général',
      })
    } catch (loadError) {
      setError(loadError.response?.data?.detail || 'Impossible de charger les critères de cette classe.')
      setCriteria([])
      setSavedCriteria([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadCriteria(selectedClass)
  }, [selectedClass])

  const syncCriteria = (nextCriteria) => {
    setCriteria(nextCriteria)
    setSavedCriteria(nextCriteria)
  }

  const handleCriterionChange = (criterionId, field, value) => {
    setCriteria(prev => prev.map(criterion => (
      criterion.id === criterionId
        ? {
            ...criterion,
            [field]: field === 'target_score' ? Number(value) : value,
          }
        : criterion
    )))
  }

  const isCriterionDirty = (criterion) => {
    const initial = savedCriteria.find(entry => entry.id === criterion.id)
    if (!initial) return false

    return (
      criterion.criterion !== initial.criterion ||
      criterion.category !== initial.category ||
      Number(criterion.target_score) !== Number(initial.target_score)
    )
  }

  const handleSaveCriterion = async (criterion) => {
    setActiveAction(`save-${criterion.id}`)
    setError('')
    setNotice('')

    try {
      const response = await evalApi.updateCriterion(selectedClass, criterion.id, {
        criterion: criterion.criterion,
        category: criterion.category,
        target_score: Number(criterion.target_score),
      })
      syncCriteria(response.data.criteria || [])
      setNotice('Le critère a bien été mis à jour.')
    } catch (saveError) {
      setError(saveError.response?.data?.detail || 'Impossible d’enregistrer ce critère.')
    } finally {
      setActiveAction('')
    }
  }

  const handleDeleteCriterion = async (criterion) => {
    const confirmed = window.confirm(`Supprimer le critère "${criterion.criterion}" ?`)
    if (!confirmed) return

    setActiveAction(`delete-${criterion.id}`)
    setError('')
    setNotice('')

    try {
      const response = await evalApi.deleteCriterion(selectedClass, criterion.id)
      syncCriteria(response.data.criteria || [])
      setNotice('Le critère a bien été supprimé.')
    } catch (deleteError) {
      setError(deleteError.response?.data?.detail || 'Impossible de supprimer ce critère.')
    } finally {
      setActiveAction('')
    }
  }

  const handleCreateCriterion = async (event) => {
    event.preventDefault()

    setActiveAction('create')
    setError('')
    setNotice('')

    try {
      const response = await evalApi.createCriterion(selectedClass, {
        criterion: newCriterion.criterion,
        category: newCriterion.category || criteria[0]?.category || 'Général',
        target_score: Number(newCriterion.targetScore),
      })
      const nextCriteria = response.data.criteria || []
      syncCriteria(nextCriteria)
      setNotice('Le nouveau critère a bien été ajouté.')
      setNewCriterion({
        ...EMPTY_NEW_CRITERION,
        category: nextCriteria[nextCriteria.length - 1]?.category || criteria[0]?.category || 'Général',
      })
    } catch (createError) {
      setError(createError.response?.data?.detail || 'Impossible d’ajouter ce critère.')
    } finally {
      setActiveAction('')
    }
  }

  const categoryCount = new Set(criteria.map(criterion => criterion.category)).size
  const hasGsFinale = selectedClass === 'GS-FINALE'
  const availableCategories = Array.from(
    new Set(
      criteria
        .map(criterion => criterion.category)
        .filter(Boolean)
    )
  )

  return (
    <div style={pageStyle}>
      <section style={heroStyle}>
        <span style={heroBadgeStyle}>Direction</span>
        <h1 style={heroTitleStyle}>Liste des critères</h1>
        <p style={heroTextStyle}>
          Consultez les critères de chaque classe, modifiez un libellé, ajustez le niveau attendu,
          ajoutez un nouveau critère ou supprimez-en un. Les changements seront utilisés dans les
          prochaines évaluations.
        </p>
      </section>

      <section style={statsGridStyle}>
        <StatCard label="Classe sélectionnée" value={getClassLabel(selectedClass) || '--'} tone="#0f766e" />
        <StatCard label="Critères actifs" value={criteria.length} tone="#2563eb" />
        <StatCard label="Catégories" value={categoryCount} tone="#ba7517" />
      </section>

      <section style={panelStyle}>
        <div style={panelHeaderStyle}>
          <div>
            <div style={sectionTagStyle}>Par classe</div>
            <h2 style={panelTitleStyle}>Choisir une classe</h2>
            <p style={panelSubStyle}>
              Sélectionnez un niveau pour afficher et administrer sa grille d’évaluation.
            </p>
          </div>

          <button
            type="button"
            onClick={() => loadCriteria(selectedClass)}
            style={secondaryButtonStyle}
          >
            Actualiser
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {DIRECTOR_CLASS_FLOW.map(classKey => {
            const active = classKey === selectedClass
            return (
              <button
                key={classKey}
                type="button"
                onClick={() => setSelectedClass(classKey)}
                style={{
                  ...classChipStyle,
                  borderColor: active ? '#60A5FA' : '#D7E2E8',
                  background: active ? '#EFF6FF' : '#FFFFFF',
                  color: active ? '#1D4ED8' : '#163A37',
                }}
              >
                {getClassLabel(classKey)}
              </button>
            )
          })}
        </div>
      </section>

      {error && (
        <section style={errorNoticeStyle}>
          {error}
        </section>
      )}

      {notice && (
        <section style={successNoticeStyle}>
          {notice}
        </section>
      )}

      <section style={twoColumnsStyle}>
        <div style={panelStyle}>
          <div style={panelHeaderStyle}>
            <div>
              <div style={sectionTagStyle}>Ajout</div>
              <h2 style={panelTitleStyle}>Ajouter un critère</h2>
              <p style={panelSubStyle}>
                Renseignez la catégorie, le texte du critère et le niveau attendu.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateCriterion} style={{ display: 'grid', gap: 14 }}>
            <CategoryField
              label="Catégorie"
              value={newCriterion.category}
              categories={availableCategories}
              placeholder="Ex. Autonomie"
              onChange={value => setNewCriterion(prev => ({ ...prev, category: value }))}
            />

            <label style={fieldBlockStyle}>
              <span style={fieldLabelStyle}>Critère</span>
              <textarea
                value={newCriterion.criterion}
                onChange={event => setNewCriterion(prev => ({ ...prev, criterion: event.target.value }))}
                placeholder="Saisissez le nouveau critère"
                rows={4}
                style={{ ...inputStyle, resize: 'vertical', minHeight: 110 }}
              />
            </label>

            <label style={fieldBlockStyle}>
              <span style={fieldLabelStyle}>Niveau attendu</span>
              <select
                value={newCriterion.targetScore}
                onChange={event => setNewCriterion(prev => ({ ...prev, targetScore: Number(event.target.value) }))}
                style={inputStyle}
              >
                {[1, 2, 3, 4, 5].map(level => (
                  <option key={level} value={level}>
                    {level} / 5
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              disabled={activeAction === 'create'}
              style={{
                ...primaryButtonStyle,
                opacity: activeAction === 'create' ? 0.7 : 1,
                cursor: activeAction === 'create' ? 'wait' : 'pointer',
              }}
            >
              {activeAction === 'create' ? 'Ajout en cours...' : 'Ajouter le critère'}
            </button>
          </form>

          {hasGsFinale && (
            <div style={tipBoxStyle}>
              Pour la classe GS finale, la spécialisation est détectée automatiquement à partir
              du texte du critère.
            </div>
          )}
        </div>

        <div style={panelStyle}>
          <div style={panelHeaderStyle}>
            <div>
              <div style={{ ...sectionTagStyle, background: '#DBEAFE', color: '#1D4ED8' }}>
                Résumé
              </div>
              <h2 style={panelTitleStyle}>{getClassLabel(selectedClass)}</h2>
              <p style={panelSubStyle}>
                {criteria.length} critère(s) actuellement configuré(s) pour cette classe.
              </p>
            </div>
          </div>

          <div style={{ display: 'grid', gap: 10 }}>
            {criteria.slice(0, 4).map(criterion => (
              <div key={`summary-${criterion.id}`} style={summaryItemStyle}>
                <strong style={{ color: '#103431' }}>{criterion.category}</strong>
                <span style={{ color: '#5f7b78', fontSize: 13 }}>
                  Niveau attendu {criterion.target_score}/5
                </span>
              </div>
            ))}

            {criteria.length > 4 && (
              <div style={miniEmptyStateStyle}>
                + {criteria.length - 4} autre(s) critère(s) dans cette classe.
              </div>
            )}
          </div>
        </div>
      </section>

      <section style={panelStyle}>
        <div style={panelHeaderStyle}>
          <div>
            <div style={sectionTagStyle}>Edition</div>
            <h2 style={panelTitleStyle}>Critères de la classe</h2>
            <p style={panelSubStyle}>
              Modifiez chaque carte puis enregistrez uniquement les lignes qui ont changé.
            </p>
          </div>
        </div>

        {loading ? (
          <div style={emptyStateStyle}>
            Chargement des critères en cours...
          </div>
        ) : criteria.length === 0 ? (
          <div style={emptyStateStyle}>
            Aucun critère trouvé pour cette classe.
          </div>
        ) : (
          <div style={criteriaGridStyle}>
            {criteria.map(criterion => {
              const dirty = isCriterionDirty(criterion)
              const isSaving = activeAction === `save-${criterion.id}`
              const isDeleting = activeAction === `delete-${criterion.id}`

              return (
                <div key={criterion.id} style={criterionCardStyle}>
                  <div style={criterionHeaderStyle}>
                    <div style={criterionIdBadgeStyle}>#{criterion.id}</div>
                    <div style={criterionLevelBadgeStyle}>Niveau attendu {criterion.target_score}/5</div>
                  </div>

                  <CategoryField
                    label="Catégorie"
                    value={criterion.category}
                    categories={availableCategories}
                    placeholder="Ex. Autonomie"
                    onChange={value => handleCriterionChange(criterion.id, 'category', value)}
                  />

                  <label style={fieldBlockStyle}>
                    <span style={fieldLabelStyle}>Critère</span>
                    <textarea
                      value={criterion.criterion}
                      onChange={event => handleCriterionChange(criterion.id, 'criterion', event.target.value)}
                      rows={4}
                      style={{ ...inputStyle, resize: 'vertical', minHeight: 110 }}
                    />
                  </label>

                  <label style={fieldBlockStyle}>
                    <span style={fieldLabelStyle}>Niveau attendu</span>
                    <select
                      value={criterion.target_score}
                      onChange={event => handleCriterionChange(criterion.id, 'target_score', event.target.value)}
                      style={inputStyle}
                    >
                      {[1, 2, 3, 4, 5].map(level => (
                        <option key={`${criterion.id}-${level}`} value={level}>
                          {level} / 5
                        </option>
                      ))}
                    </select>
                  </label>

                  {criterion.specialization && (
                    <div style={specializationBadgeStyle}>
                      Spécialisation détectée: {criterion.specialization}
                    </div>
                  )}

                  <div style={actionsRowStyle}>
                    <button
                      type="button"
                      onClick={() => handleSaveCriterion(criterion)}
                      disabled={!dirty || isSaving || isDeleting}
                      style={{
                        ...primaryButtonStyle,
                        flex: 1,
                        opacity: !dirty || isSaving || isDeleting ? 0.7 : 1,
                        cursor: !dirty || isSaving || isDeleting ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {isSaving ? 'Enregistrement...' : 'Enregistrer'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteCriterion(criterion)}
                      disabled={isSaving || isDeleting}
                      style={{
                        ...dangerButtonStyle,
                        opacity: isSaving || isDeleting ? 0.7 : 1,
                        cursor: isSaving || isDeleting ? 'wait' : 'pointer',
                      }}
                    >
                      {isDeleting ? 'Suppression...' : 'Supprimer'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

function StatCard({ label, value, tone }) {
  return (
    <div style={{ ...panelStyle, padding: 20 }}>
      <div style={{ fontSize: 13, color: '#64748b', marginBottom: 10 }}>{label}</div>
      <div style={{ fontSize: 30, fontWeight: 800, color: tone }}>{value}</div>
    </div>
  )
}

function CategoryField({ label, value, onChange, categories, placeholder }) {
  const uniqueCategories = Array.from(new Set((categories || []).filter(Boolean)))

  return (
    <div style={fieldBlockStyle}>
      <span style={fieldLabelStyle}>{label}</span>
      <input
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        style={inputStyle}
      />

      {uniqueCategories.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={categoryHintStyle}>Choisir une catégorie existante</div>
          <div style={categoryChipRowStyle}>
            {uniqueCategories.map(category => {
              const active = category === value

              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => onChange(category)}
                  style={{
                    ...categoryChoiceChipStyle,
                    background: active ? '#4338CA' : '#F3F4F6',
                    color: active ? '#FFFFFF' : '#667085',
                    boxShadow: active ? '0 8px 20px rgba(67,56,202,0.18)' : 'none',
                  }}
                >
                  {category}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

const pageStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 24,
}

const heroStyle = {
  background: 'linear-gradient(135deg, #0f4c45 0%, #0f766e 55%, #14b8a6 100%)',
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
  maxWidth: 780,
  lineHeight: 1.7,
  color: 'rgba(255,255,255,0.86)',
  fontSize: 15,
}

const statsGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
  gap: 16,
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

const classChipStyle = {
  borderRadius: 999,
  border: '1px solid #D7E2E8',
  padding: '9px 14px',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
}

const primaryButtonStyle = {
  border: 'none',
  borderRadius: 12,
  padding: '12px 16px',
  background: 'linear-gradient(135deg, #0f766e, #14b8a6)',
  color: '#fff',
  fontSize: 14,
  fontWeight: 700,
}

const secondaryButtonStyle = {
  borderRadius: 12,
  border: '1px solid #cfe4df',
  padding: '11px 16px',
  background: '#f8fcfb',
  color: '#0f766e',
  fontSize: 14,
  fontWeight: 700,
  cursor: 'pointer',
}

const dangerButtonStyle = {
  borderRadius: 12,
  border: '1px solid #fecaca',
  padding: '12px 16px',
  background: '#fff5f5',
  color: '#b91c1c',
  fontSize: 14,
  fontWeight: 700,
}

const twoColumnsStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
  gap: 18,
}

const fieldBlockStyle = {
  display: 'grid',
  gap: 8,
}

const fieldLabelStyle = {
  fontSize: 12,
  fontWeight: 700,
  color: '#335451',
  textTransform: 'uppercase',
  letterSpacing: 0.5,
}

const inputStyle = {
  width: '100%',
  borderRadius: 12,
  border: '1px solid #D7E2E8',
  padding: '12px 14px',
  fontSize: 14,
  color: '#103431',
  background: '#FFFFFF',
  boxSizing: 'border-box',
  fontFamily: 'inherit',
}

const categoryHintStyle = {
  fontSize: 12,
  color: '#667085',
  fontWeight: 600,
}

const categoryChipRowStyle = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
}

const categoryChoiceChipStyle = {
  border: 'none',
  borderRadius: 999,
  padding: '8px 12px',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  transition: 'all 0.15s ease',
}

const tipBoxStyle = {
  marginTop: 16,
  borderRadius: 16,
  padding: '14px 16px',
  background: '#fff8eb',
  border: '1px dashed #f4c878',
  color: '#8a560f',
  fontSize: 13,
  lineHeight: 1.6,
}

const summaryItemStyle = {
  borderRadius: 14,
  padding: '12px 14px',
  background: '#f8fcfb',
  border: '1px solid #d9ece9',
  display: 'flex',
  justifyContent: 'space-between',
  gap: 10,
  flexWrap: 'wrap',
}

const miniEmptyStateStyle = {
  fontSize: 13,
  color: '#64748b',
}

const criteriaGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: 16,
}

const criterionCardStyle = {
  borderRadius: 18,
  border: '1px solid #d9ece9',
  background: '#f8fcfb',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
}

const criterionHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
}

const criterionIdBadgeStyle = {
  display: 'inline-flex',
  padding: '5px 10px',
  borderRadius: 999,
  background: '#e6fffb',
  color: '#0f766e',
  fontSize: 12,
  fontWeight: 800,
}

const criterionLevelBadgeStyle = {
  display: 'inline-flex',
  padding: '5px 10px',
  borderRadius: 999,
  background: '#eff6ff',
  color: '#1d4ed8',
  fontSize: 12,
  fontWeight: 700,
}

const specializationBadgeStyle = {
  borderRadius: 12,
  padding: '10px 12px',
  background: '#fff8eb',
  border: '1px solid #f4c878',
  color: '#8a560f',
  fontSize: 12,
  fontWeight: 700,
}

const actionsRowStyle = {
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
}

const emptyStateStyle = {
  borderRadius: 16,
  padding: '18px 16px',
  background: '#f6fbfa',
  border: '1px dashed #c7ded9',
  color: '#5f7b78',
}

const errorNoticeStyle = {
  borderRadius: 16,
  padding: '18px 16px',
  background: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#991b1b',
}

const successNoticeStyle = {
  borderRadius: 16,
  padding: '18px 16px',
  background: '#ecfdf5',
  border: '1px solid #bbf7d0',
  color: '#166534',
}
