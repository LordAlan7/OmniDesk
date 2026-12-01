<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ApiError } from '@/api/http'
import { useSessionStore } from '@/stores/session'
import AppIcon from '@/components/AppIcon.vue'

const session = useSessionStore()
const router = useRouter()
const route = useRoute()

const email = ref('')
const password = ref('')
const loading = ref(false)
const errorMessage = ref('')
const fieldErrors = ref<{ email?: string; password?: string }>({})

const expired = computed(() => route.query.reason === 'expired')

/** Solo permite redirecciones a rutas internas. */
function safeRedirect(): string {
  const redirect = route.query.redirect

  if (
    typeof redirect === 'string' &&
    redirect.startsWith('/') &&
    !redirect.startsWith('//') &&
    !redirect.includes('\\')
  ) {
    return redirect
  }

  // Mantiene la navegación según los permisos del usuario.
  return session.can('users:read:list')
    ? '/users'
    : '/knowledge/documents'
}

function validate(): boolean {
  fieldErrors.value = {}

  if (!email.value.trim()) {
    fieldErrors.value.email = 'El correo es obligatorio.'
  }

  if (!password.value) {
    fieldErrors.value.password = 'La contraseña es obligatoria.'
  }

  return Object.keys(fieldErrors.value).length === 0
}

async function onSubmit() {
  if (loading.value) return

  errorMessage.value = ''

  if (!validate()) return

  loading.value = true

  try {
    await session.login(email.value.trim(), password.value)
    password.value = ''

    await router.replace(safeRedirect())
  } catch (e) {
    if (e instanceof ApiError && e.kind === 'network') {
      errorMessage.value =
        'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'
    } else if (e instanceof ApiError && e.kind === 'server') {
      errorMessage.value =
        'El servidor tuvo un problema. Inténtalo de nuevo más tarde.'
    } else if (e instanceof ApiError && e.status === 429) {
      errorMessage.value =
        'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.'
    } else if (e instanceof ApiError && e.status === 400) {
      errorMessage.value = 'Revisa los datos ingresados.'
    } else {
      // No revelar si la cuenta existe o si la contraseña es incorrecta.
      errorMessage.value = 'Correo o contraseña incorrectos.'
    }
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="login-page">
    <div class="login-wrap">
      <div class="brand-block">
        <span class="brand-icon"><AppIcon name="headset" :size="24" :stroke="1.7" /></span>
        <h1>Iniciar sesión</h1>
        <p class="description">OmniDesk</p>
      </div>

      <section class="login-card">
        <p v-if="expired" class="alert info" data-testid="login-expired">
          <AppIcon name="alert" :size="16" />
          <span>Tu sesión terminó. Inicia sesión de nuevo.</span>
        </p>

        <p v-if="errorMessage" class="alert danger" role="alert" data-testid="login-error">
          <AppIcon name="alert" :size="16" />
          <span>{{ errorMessage }}</span>
        </p>

        <form novalidate :aria-busy="loading" @submit.prevent="onSubmit">
          <div class="field">
            <label for="email">Correo electrónico</label>
            <input
              id="email"
              v-model="email"
              type="email"
              autocomplete="username"
              placeholder="correo@empresa.com"
              data-testid="login-email"
              :disabled="loading"
              :aria-invalid="!!fieldErrors.email"
              required
            />
            <p v-if="fieldErrors.email" class="error" data-testid="login-email-error">
              {{ fieldErrors.email }}
            </p>
          </div>

          <div class="field">
            <label for="password">Contraseña</label>
            <input
              id="password"
              v-model="password"
              type="password"
              autocomplete="current-password"
              placeholder="Tu contraseña"
              data-testid="login-password"
              :disabled="loading"
              :aria-invalid="!!fieldErrors.password"
              required
            />
            <p v-if="fieldErrors.password" class="error" data-testid="login-password-error">
              {{ fieldErrors.password }}
            </p>
          </div>

          <button type="submit" :disabled="loading" data-testid="login-submit">
            {{ loading ? 'Iniciando sesión…' : 'Entrar' }}
          </button>
        </form>
      </section>
    </div>
  </main>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--app-bg);
  color: var(--text);
}
.login-wrap {
  width: 100%;
  max-width: 400px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.brand-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  text-align: center;
}
.brand-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-bottom: 8px;
  border-radius: var(--radius-md);
  background: var(--brand);
  color: #fff;
}
h1 {
  margin: 0;
  font-size: 1.5rem;
}
.description {
  margin: 0;
  font-size: 0.875rem;
  color: var(--text-muted);
}
.login-card {
  padding: 32px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
}
form {
  display: grid;
  gap: 16px;
}
.field {
  display: grid;
  gap: 6px;
}
label {
  font-size: 0.875rem;
  font-weight: 500;
}
input {
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 0.875rem;
}
input:focus {
  outline: 2px solid var(--brand);
  outline-offset: 0;
  border-color: var(--brand);
}
input[aria-invalid='true'] {
  border-color: var(--danger-text);
}
.error {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--danger-text);
}
.alert {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 16px;
  padding: 10px 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  font-size: 0.875rem;
}
.alert.danger {
  background: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-text);
}
.alert.info {
  background: var(--brand-soft);
  border-color: var(--brand-border);
  color: var(--brand-text);
}
button {
  height: 36px;
  margin-top: 4px;
  border: 0;
  border-radius: var(--radius-md);
  background: var(--brand);
  color: #fff;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
}
button:hover:not(:disabled) {
  background: var(--brand-hover);
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
button:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
</style>
