export default function StudentIdentityCard({
  student,
  classKey = '',
  title = '',
  accent = '#534AB7',
  surface = '#F5F3FF',
}) {
  if (!student) return null

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: 16,
      padding: 16,
      borderRadius: 16,
      background: surface,
      border: '1px solid rgba(83,74,183,0.14)',
      flexWrap: 'wrap',
    }}>
      <div style={{
        width: 88,
        height: 88,
        borderRadius: 20,
        overflow: 'hidden',
        background: '#fff',
        border: '2px solid rgba(255,255,255,0.85)',
        boxShadow: '0 8px 18px rgba(15,23,42,0.08)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}>
        {student.photoUrl ? (
          <img
            src={student.photoUrl}
            alt={student.name}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <div style={{ fontSize: 34 }}>🧒</div>
        )}
      </div>

      <div style={{ flex: 1, minWidth: 220 }}>
        {title && (
          <div style={{
            display: 'inline-flex',
            padding: '4px 10px',
            borderRadius: 999,
            background: '#fff',
            color: accent,
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: 0.7,
            textTransform: 'uppercase',
            marginBottom: 10,
          }}>
            {title}
          </div>
        )}

        <div style={{ fontSize: 18, fontWeight: 800, color: '#1a1640' }}>
          {student.name}
        </div>
        <div style={{ fontSize: 13, color: '#617080', marginTop: 6, lineHeight: 1.6 }}>
          Classe : {classKey || student.class_key || 'Non renseignée'}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {student.ficheUrl ? (
          <a
            href={student.ficheUrl}
            target="_blank"
            rel="noreferrer"
            style={{
              textDecoration: 'none',
              borderRadius: 12,
              padding: '10px 14px',
              background: '#fff',
              border: '1px solid rgba(83,74,183,0.18)',
              color: accent,
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            Voir la fiche
          </a>
        ) : (
          <div style={{
            borderRadius: 12,
            padding: '10px 14px',
            background: 'rgba(255,255,255,0.65)',
            color: '#72808d',
            fontSize: 13,
            fontWeight: 700,
          }}>
            Pas de fiche
          </div>
        )}
      </div>
    </div>
  )
}
