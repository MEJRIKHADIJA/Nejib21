import axios from 'axios'

const client = axios.create({
  baseURL: 'http://localhost:8000',  // direct, pas de proxy
  timeout: 60000,
})

// Intercepteur pour déboguer les erreurs
client.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error('[API Error]', error.config?.url, error.response?.status, error.message)
    return Promise.reject(error)
  }
)

export const studentsApi = {
  getClasses: () => client.get('/students/classes'),
  getStudentsByClass: (classKey) => client.get(`/students/class/${classKey}`),
  getStudent: (id) => client.get(`/students/${id}`),
  uploadPhoto: (id, file) => {
    const formData = new FormData()
    formData.append('file', file)
    return client.post(`/students/${id}/photo`, formData)
  },
  uploadFiche: (id, file) => {
    const formData = new FormData()
    formData.append('file', file)
    return client.post(`/students/${id}/fiche`, formData)
  },
  deleteFiche: (id) => client.delete(`/students/${id}/fiche`),
  createAdmittedCandidate: (data) => client.post('/students/admitted-candidate', data),
}

export const evalApi = {
  getCriteria: (classKey) => client.get(`/eval/criteria/${classKey}`),
  createCriterion: (classKey, data) => client.post(`/eval/criteria/${classKey}`, data),
  updateCriterion: (classKey, criterionId, data) => client.put(`/eval/criteria/${classKey}/${criterionId}`, data),
  deleteCriterion: (classKey, criterionId) => client.delete(`/eval/criteria/${classKey}/${criterionId}`),
  evaluateIndividual: (data) => client.post('/eval/individual', data, { timeout: 120000 }),
  evaluateClass: (data) => client.post('/eval/class', data, { timeout: 180000 }),
  getStudentHistory: (studentId, limit = 20) =>
    client.get(`/eval/history/student/${studentId}`, { params: { limit } }),
  getClassHistory: (classKey, limit = 20) =>
    client.get(`/eval/history/class/${classKey}`, { params: { limit } }),
}

export const chatApi = {
  send: (message, context = '') => client.post('/chat/', { message, context }),
}

export default client
export const enseignantesApi = {
  getAll: () => client.get('/enseignantes/'),
  getLevels: () => client.get('/enseignantes/niveaux'),
  create: (data) => client.post('/enseignantes/', data),
  update: (id, data) => client.put(`/enseignantes/${id}`, data),
  getAccessDirectory: () => client.get('/enseignantes/access-directory'),
  updateAccessCode: (id, accessCode) =>
    client.put(`/enseignantes/${id}/access-code`, { access_code: accessCode }),
  updateDirectionAccessCode: (id, accessCode) =>
    client.put(`/enseignantes/direction/${id}/access-code`, { access_code: accessCode }),
  loginPresidente: (data) => client.post('/enseignantes/presidente/login', data),
  requestPresidentePasswordReset: (email) =>
    client.post('/enseignantes/presidente/request-reset', { email }),
  getPresidenteResetTokenStatus: (token) =>
    client.get(`/enseignantes/presidente/reset-token/${encodeURIComponent(token)}`),
  resetPresidentePassword: (token, newPassword) =>
    client.post('/enseignantes/presidente/reset-password', { token, new_password: newPassword }),
  updatePresidentePassword: (newPassword) =>
    client.put('/enseignantes/presidente/password', { new_password: newPassword }),
  getById: (id) => client.get(`/enseignantes/${id}`),
}


