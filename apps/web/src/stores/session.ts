import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { api, setAccessToken } from '@/api/http'

export interface SessionUser {
  id: number
  name: string
  email: string
  roles: string[]
  permissions: string[]
}

interface LoginResponse {
  accessToken: string
  expiresAt: string
  user: SessionUser
}

const TOKEN_KEY = 'omnidesk.token'

export const readStoredToken = (): string | null => sessionStorage.getItem(TOKEN_KEY)

// 👇 Variable global fuera del store para evitar peticiones duplicadas
let restoringPromise: Promise<SessionUser | null> | null = null

export const useSessionStore = defineStore('session', () => {
  const user = ref<SessionUser | null>(null)
  const restored = ref(false)

  const isAuthenticated = computed(() => user.value !== null)

  function can(...permissions: string[]): boolean {
    if (permissions.length === 0) return true
    const own = user.value?.permissions ?? []
    return permissions.some((p) => own.includes(p))
  }

  function clear(): void {
    user.value = null
    setAccessToken(null)
    sessionStorage.removeItem(TOKEN_KEY)
    restored.value = false // Permite volver a restaurar si es necesario
  }

  async function login(email: string, password: string): Promise<void> {
    const data = await api<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    })
    setAccessToken(data.accessToken)
    sessionStorage.setItem(TOKEN_KEY, data.accessToken)
    user.value = data.user
    restored.value = true // Ya está autenticado
  }

  async function restore(): Promise<void> {
    if (restored.value) return
    if (restoringPromise) {
      await restoringPromise
      return
    }

    const saved = readStoredToken()
    if (saved) {
      setAccessToken(saved)
      restoringPromise = api<SessionUser>('/auth/me')
        .then((data) => {
          user.value = data
          return data
        })
        .catch(() => {
          clear()
          return null
        })
        .finally(() => {
          restoringPromise = null
          restored.value = true
        })
      await restoringPromise
    } else {
      restored.value = true
    }
  }

  /** Función de utilidad para otros composables (como useFormAccess) */
  async function refreshSession(): Promise<SessionUser | null> {
    if (user.value) return user.value
    await restore()
    return user.value
  }

  async function logout(): Promise<void> {
    try {
      await api<void>('/auth/logout', { method: 'POST' })
    } catch {
      // ignore
    } finally {
      clear()
    }
  }

  return { user, restored, isAuthenticated, can, clear, login, restore, refreshSession, logout }
})