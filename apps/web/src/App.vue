<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'

import DashboardLayout from '@/views/layouts/DashboardLayout.vue'
import { useSessionStore } from '@/stores/session'
import { useNotificationsStore } from '@/stores/notifications'

const session = useSessionStore()
const route = useRoute()
const notifications = useNotificationsStore()

function handleVisibilityAndFocus() {
  if (document.visibilityState === 'visible') {
    void notifications.refreshUnread()
  }
}

// FR-020: sondeo de notificaciones mientras haya sesión activa.
onMounted(() => {
  watch(
    () => session.isAuthenticated,
    (isAuth) => {
      if (isAuth) {
        void notifications.refreshUnread()
        notifications.startPolling(30000)
        window.addEventListener('focus', handleVisibilityAndFocus)
      } else {
        notifications.stopPolling()
        notifications.reset()
        window.removeEventListener('focus', handleVisibilityAndFocus)
      }
    },
    { immediate: true },
  )
})

onUnmounted(() => {
  notifications.stopPolling()
  window.removeEventListener('focus', handleVisibilityAndFocus)
})
</script>

<template>
  <!-- Pantallas con sesión: sidebar + header. Pantallas públicas (login, acceso denegado): sin marco. -->
  <DashboardLayout v-if="session.isAuthenticated && !route.meta.public">
    <RouterView />
  </DashboardLayout>
  <RouterView v-else />
</template>
