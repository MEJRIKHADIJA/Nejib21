import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { enseignantesApi } from '../api/client'

function getResetErrorMessage(reason) {
  if (reason === 'used') return 'Ce lien de réinitialisation a déjà été utilisé.'
  if (reason === 'expired') return 'Ce lien de réinitialisation a expiré.'
  if (reason === 'missing') return 'Lien de réinitialisation manquant.'
  return 'Ce lien de réinitialisation est invalide.'
}

export default function PresidenteResetPasswordPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') || ''

  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  useEffect(() => {
    if (!token) {
      setLoading(false)
      setError('Lien de réinitialisation manquant.')
      return
    }

    let cancelled = false

    async function loadStatus() {
      setLoading(true)
      setError('')

      try {
        const response = await enseignantesApi.getPresidenteResetTokenStatus(token)
        if (cancelled) return

        if (!response.data.valid) {
          setStatus(null)
          setError(getResetErrorMessage(response.data.reason))
          return
        }

        setStatus(response.data)
      } catch (loadError) {
        if (cancelled) return
        setError(
          loadError.response?.data?.detail || 'Impossible de vérifier ce lien de réinitialisation.'
        )
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadStatus()

    return () => {
      cancelled = true
    }
  }, [token])

  const handleSubmit = async () => {
    if (password.trim().length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caractères.')
      return
    }

    if (password !== confirmPassword) {
      setError('La confirmation du mot de passe ne correspond pas.')
      return
    }

    setSubmitting(true)
    setError('')
    setSuccess('')

    try {
      await enseignantesApi.resetPresidentePassword(token, password)
      setSuccess('Mot de passe réinitialisé avec succès. Redirection vers l’accueil...')
      setPassword('')
      setConfirmPassword('')
      window.setTimeout(() => navigate('/accueil'), 1500)
    } catch (submitError) {
      setError(
        submitError.response?.data?.detail || 'Impossible de réinitialiser le mot de passe.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div style={pageStyle}>
      <section style={cardStyle}>
        <span style={badgeStyle}>Réinitialisation</span>
        <h1 style={titleStyle}>Mot de passe Présidente</h1>
        <p style={textStyle}>
          Définissez un nouveau mot de passe pour l’accès présidente.
        </p>

        {loading ? (
          <div style={emptyStateStyle}>Vérification du lien...</div>
        ) : (
          <>
            {status?.valid && (
              <div style={infoBoxStyle}>
                Adresse mail concernée : <strong>{status.email}</strong>
              </div>
            )}

            {error && (
              <div style={errorNoticeStyle}>
                {error}
              </div>
            )}

            {success && (
              <div style={successNoticeStyle}>
                {success}
              </div>
            )}

            {status?.valid && !success && (
              <div style={formStyle}>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value)
                    setError('')
                  }}
                  placeholder="Nouveau mot de passe"
                  style={inputStyle}
                />

                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value)
                    setError('')
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      handleSubmit()
                    }
                  }}
                  placeholder="Confirmer le mot de passe"
                  style={inputStyle}
                />

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting || !password.trim() || !confirmPassword.trim()}
                  style={{
                    ...buttonStyle,
                    background: submitting || !password.trim() || !confirmPassword.trim()
                      ? '#d1d5db'
                      : 'linear-gradient(135deg, #0F766E, #14B8A6)',
                    boxShadow: submitting || !password.trim() || !confirmPassword.trim()
                      ? 'none'
                      : '0 12px 28px rgba(15,118,110,0.18)',
                  }}
                >
                  {submitting ? 'Réinitialisation...' : 'Enregistrer le nouveau mot de passe'}
                </button>
              </div>
            )}
          </>
        )}

        <Link to="/accueil" style={backLinkStyle}>
          Retour à l’accueil
        </Link>
      </section>
    </div>
  )
}

const pageStyle = {
  minHeight: '100vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
}

const cardStyle = {
  width: '100%',
  maxWidth: 520,
  background: '#fff',
  borderRadius: 28,
  padding: '34px 30px',
  boxShadow: '0 22px 50px rgba(15,23,42,0.10)',
  border: '1px solid #dbe7e5',
  display: 'flex',
  flexDirection: 'column',
  gap: 18,
}

const badgeStyle = {
  display: 'inline-flex',
  width: 'fit-content',
  padding: '5px 12px',
  borderRadius: 999,
  background: '#CCFBF1',
  color: '#0F766E',
  fontSize: 12,
  fontWeight: 800,
  textTransform: 'uppercase',
  letterSpacing: 0.7,
}

const titleStyle = {
  fontSize: 32,
  fontWeight: 900,
  color: '#103431',
  margin: 0,
}

const textStyle = {
  margin: 0,
  fontSize: 15,
  lineHeight: 1.7,
  color: '#5f7b78',
}

const formStyle = {
  display: 'grid',
  gap: 12,
}

const inputStyle = {
  width: '100%',
  padding: '12px 14px',
  borderRadius: 12,
  border: '1.5px solid #99F6E4',
  boxSizing: 'border-box',
  outline: 'none',
  fontSize: 14,
}

const buttonStyle = {
  border: 'none',
  borderRadius: 12,
  padding: '13px 16px',
  color: '#fff',
  fontSize: 14,
  fontWeight: 800,
  cursor: 'pointer',
}

const emptyStateStyle = {
  borderRadius: 16,
  padding: '16px 14px',
  background: '#f6fbfa',
  border: '1px dashed #c7ded9',
  color: '#5f7b78',
}

const infoBoxStyle = {
  borderRadius: 16,
  padding: '14px 16px',
  background: '#F0FDFA',
  border: '1px solid #99F6E4',
  color: '#115E59',
}

const errorNoticeStyle = {
  borderRadius: 16,
  padding: '16px 14px',
  background: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#991b1b',
}

const successNoticeStyle = {
  borderRadius: 16,
  padding: '16px 14px',
  background: '#ecfdf5',
  border: '1px solid #a7f3d0',
  color: '#166534',
}

const backLinkStyle = {
  color: '#0F766E',
  fontWeight: 700,
  textDecoration: 'none',
}
