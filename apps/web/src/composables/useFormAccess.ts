import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api/http'
import { useSessionStore } from '@/stores/session'

export function useFormAccess(
  permissions: string[],
  isBusy: () => boolean,
  discard: () => void,
) {
  const router = useRouter()
  const session = useSessionStore()
  const authorized = ref(session.can(...permissions))

  let disposed = false
  let checking = false
  let timer: ReturnType<typeof setInterval> | undefined

  async function deny(destination: string): Promise<false> {
    authorized.value = false
    discard()
    await router.replace(destination)
    return false
  }

  async function ensureAccess(): Promise<boolean> {
    if (disposed || checking) return false
    checking = true

    try {
      // Usamos el store unificado (que ya maneja el bucle con restoringPromise)
      if (!session.user) {
        await session.restore()
      }

      if (disposed) return false

      if (!session.isAuthenticated) {
        return await deny('/login')
      }

      if (!session.can(...permissions)) {
        return await deny('/access-denied')
      }

      authorized.value = true
      return true
    } catch (cause) {
      if (disposed) return false

      if (cause instanceof ApiError && cause.status === 401) {
        session.clear()
        return await deny('/login')
      }

      return await deny('/access-denied?reason=unavailable')
    } finally {
      checking = false
    }
  }

  async function handleAccessError(cause: unknown): Promise<boolean> {
    if (!(cause instanceof ApiError)) return false

    if (cause.status === 401) {
      session.clear()
      await deny('/login')
      return true
    }

    if (cause.status === 403) {
      await deny('/access-denied')
      return true
    }

    return false
  }

  function revalidate() {
    if (!disposed && !isBusy() && document.visibilityState === 'visible') {
      void ensureAccess()
    }
  }

  onMounted(() => {
    revalidate()
    window.addEventListener('focus', revalidate)
    timer = setInterval(revalidate, 30000)
  })

  onUnmounted(() => {
    disposed = true
    window.removeEventListener('focus', revalidate)
    if (timer !== undefined) clearInterval(timer)
    discard()
  })

  return { authorized, ensureAccess, handleAccessError }
}

export function usePermissionVisibility(permission: string) {
  const session = useSessionStore()
  const visible = computed(() => session.can(permission))
  return { visible }
}