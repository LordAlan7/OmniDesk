<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import type { IconName } from '@/components/icons'
import { useSessionStore } from '@/stores/session'
import { useNotificationsStore } from '@/stores/notifications'

interface NavItem {
  to: string
  label: string
  icon: IconName
  testid?: string
  visible: () => boolean
  match: (pathname: string) => boolean
}

interface NavGroupDef {
  id: string
  label: string
  icon: IconName
  links: NavItem[]
}

const router = useRouter()
const route = useRoute()
const session = useSessionStore()
const notifications = useNotificationsStore()

const exact = (path: string) => (p: string) => p === path
const startsWith = (path: string) => (p: string) => p === path || p.startsWith(`${path}/`)

// Mismo criterio que el listado de tickets del dashboard (NFR-006).
const canOpenTickets = () =>
  session.can('tickets:read:all') ||
  (session.user?.roles.includes('Technician') === true && session.can('tickets:read'))

const GROUPS: NavGroupDef[] = [
  {
    id: 'panel',
    label: 'Panel',
    icon: 'dashboard',
    links: [
      { to: '/', label: 'Resumen', icon: 'dashboard', visible: () => true, match: exact('/') },
      {
        to: '/support-dashboard',
        label: 'Panel de soporte',
        icon: 'chart',
        visible: () => session.can('reports:read:global'),
        match: startsWith('/support-dashboard'),
      },
    ],
  },
  {
    id: 'tickets',
    label: 'Tickets',
    icon: 'ticket',
    links: [
      {
        to: '/tickets/new',
        label: 'Crear ticket',
        icon: 'plus',
        visible: () => session.can('tickets:create'),
        match: exact('/tickets/new'),
      },
      {
        to: '/my-tickets',
        label: 'Mis tickets',
        icon: 'ticket',
        visible: () => session.can('tickets:read'),
        match: startsWith('/my-tickets'),
      },
      {
        to: '/tickets',
        label: 'Consultar tickets',
        icon: 'list',
        visible: canOpenTickets,
        match: (p) => startsWith('/tickets')(p) && p !== '/tickets/new',
      },
    ],
  },
  {
    id: 'conocimiento',
    label: 'Conocimiento',
    icon: 'book',
    links: [
      {
        to: '/knowledge/documents',
        label: 'Biblioteca de documentos',
        icon: 'book',
        visible: () => session.can('knowledge:read'),
        match: startsWith('/knowledge'),
      },
      {
        to: '/ai/assistant',
        label: 'Asistente técnico',
        icon: 'robot',
        visible: () => session.can('ai:query'),
        match: exact('/ai/assistant'),
      },
      {
        to: '/ai/sources',
        label: 'Fuentes para IA',
        icon: 'database',
        visible: () => session.can('ai:sources:read'),
        match: exact('/ai/sources'),
      },
    ],
  },
  {
    id: 'inventario',
    label: 'Inventario',
    icon: 'package',
    links: [
      {
        to: '/inventory/vehicle',
        label: 'Consulta de moto',
        icon: 'motorbike',
        testid: 'nav-inventory',
        visible: () => session.can('inventory:read'),
        match: exact('/inventory/vehicle'),
      },
      {
        to: '/inventory/parts',
        label: 'Búsqueda de refacciones',
        icon: 'wrench',
        testid: 'nav-parts',
        visible: () => session.can('inventory:read'),
        match: exact('/inventory/parts'),
      },
    ],
  },
  {
    id: 'admin',
    label: 'Administración',
    icon: 'users',
    links: [
      {
        to: '/users',
        label: 'Usuarios',
        icon: 'users',
        testid: 'nav-admin',
        visible: () => session.can('users:read:list'),
        match: (p) => startsWith('/users')(p) || startsWith('/admin/users')(p),
      },
      {
        to: '/audit',
        label: 'Auditoría',
        icon: 'audit',
        visible: () => session.can('audit:read'),
        match: exact('/audit'),
      },
    ],
  },
  {
    id: 'config',
    label: 'Configuraciones',
    icon: 'settings',
    links: [
      {
        to: '/settings',
        label: 'Configuración',
        icon: 'settings',
        visible: () => true,
        match: exact('/settings'),
      },
    ],
  },
]

const visibleGroups = computed(() =>
  GROUPS.map((g) => ({ ...g, links: g.links.filter((l) => l.visible()) })).filter(
    (g) => g.links.length > 0,
  ),
)

const activeGroupId = computed(
  () => visibleGroups.value.find((g) => g.links.some((l) => l.match(route.path)))?.id,
)

// Todos los grupos arrancan abiertos; el usuario puede plegarlos.
const collapsed = ref<Record<string, boolean>>({})
const isOpen = (id: string) => !collapsed.value[id]
const toggleGroup = (id: string) => {
  collapsed.value[id] = !collapsed.value[id]
}
// Si se navega a un grupo plegado, se vuelve a abrir.
watch(activeGroupId, (id) => {
  if (id) collapsed.value[id] = false
})

const drawerOpen = ref(false)
watch(
  () => route.fullPath,
  () => {
    drawerOpen.value = false
  },
)

const canSeeNotifications = computed(() => session.can('notifications:read:own'))
const unread = computed(() => notifications.unreadCount)
const badgeText = computed(() => (unread.value > 99 ? '99+' : String(unread.value)))

const displayName = computed(() => session.user?.email || session.user?.name || '')

const onFocus = () => {
  if (canSeeNotifications.value) void notifications.refreshUnread()
}

onMounted(() => {
  if (canSeeNotifications.value) {
    void notifications.refreshUnread()
    notifications.startPolling()
    window.addEventListener('focus', onFocus)
  }
})

onBeforeUnmount(() => {
  notifications.stopPolling()
  window.removeEventListener('focus', onFocus)
})

async function handleLogout() {
  notifications.stopPolling()
  notifications.reset()
  await session.logout()
  await router.replace('/login')
}
</script>

<template>
  <div class="shell">
    <header class="shell-header">
      <div class="header-left">
        <button
          type="button"
          class="icon-btn burger"
          aria-label="Abrir menú"
          :aria-expanded="drawerOpen"
          @click="drawerOpen = !drawerOpen"
        >
          <AppIcon name="menu" :size="20" />
        </button>
        <span class="logo-badge"><AppIcon name="headset" :size="18" :stroke="1.8" /></span>
        <span class="logo-text">OmniDesk</span>
      </div>

      <div class="header-right">
        <RouterLink
          v-if="canSeeNotifications"
          to="/notifications"
          class="icon-btn bell"
          aria-label="Notificaciones"
          data-testid="nav-notifications"
        >
          <AppIcon name="bell" :size="20" :stroke="1.6" />
          <span v-if="unread > 0" class="bell-badge" data-testid="notifications-badge">
            {{ badgeText }}
          </span>
        </RouterLink>

        <span class="user-email">{{ displayName }}</span>

        <button type="button" class="logout-btn" data-testid="nav-logout" @click="handleLogout">
          <AppIcon name="logout" :size="14" />
          Salir
        </button>
      </div>
    </header>

    <div v-if="drawerOpen" class="backdrop" @click="drawerOpen = false" />

    <aside class="shell-nav" :class="{ open: drawerOpen }" aria-label="Navegación principal">
      <nav class="nav-scroll">
        <div v-for="group in visibleGroups" :key="group.id" class="nav-group">
          <button
            type="button"
            class="group-btn"
            :class="{ 'group-active': group.id === activeGroupId }"
            :aria-expanded="isOpen(group.id)"
            @click="toggleGroup(group.id)"
          >
            <span class="group-icon"><AppIcon :name="group.icon" :size="18" :stroke="1.6" /></span>
            <span class="group-label">{{ group.label }}</span>
            <span class="chevron" :class="{ open: isOpen(group.id) }">
              <AppIcon name="chevron" :size="14" />
            </span>
          </button>

          <ul v-show="isOpen(group.id)" class="group-links">
            <li v-for="link in group.links" :key="link.to">
              <RouterLink
                :to="link.to"
                class="nav-link"
                :class="{ active: link.match(route.path) }"
                :data-testid="link.testid"
                :aria-current="link.match(route.path) ? 'page' : undefined"
              >
                <AppIcon :name="link.icon" :size="16" :stroke="1.5" />
                <span>{{ link.label }}</span>
              </RouterLink>
            </li>
          </ul>
        </div>
      </nav>
    </aside>

    <main class="shell-main">
      <div class="content-container app-content">
        <RouterView />
      </div>
    </main>
  </div>
</template>

<style scoped>
.shell {
  min-height: 100%;
  background: var(--app-bg);
}

/* ---------- Header ---------- */
.shell-header {
  position: fixed;
  inset: 0 0 auto 0;
  height: var(--header-h);
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px;
  background: var(--chrome);
  border-bottom: 1px solid var(--border);
}
.header-left,
.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.logo-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: var(--radius-md);
  background: var(--brand);
  color: #fff;
}
.logo-text {
  font-weight: 600;
  line-height: 1.1;
  color: var(--text);
}
.user-email {
  margin: 0 4px;
  font-size: 0.875rem;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.icon-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  text-decoration: none;
}
.icon-btn:hover {
  background: var(--app-hover);
}
.burger {
  display: none;
}
.bell-badge {
  position: absolute;
  top: 1px;
  right: 0;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: #fa5252;
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
}
.logout-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-muted);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
}
.logout-btn:hover {
  background: var(--app-hover);
  color: var(--text);
}

/* ---------- Sidebar ---------- */
.shell-nav {
  position: fixed;
  top: var(--header-h);
  bottom: 0;
  left: 0;
  width: var(--sidebar-w);
  z-index: 20;
  padding: 12px;
  background: var(--chrome);
  border-right: 1px solid var(--border);
}
.nav-scroll {
  height: 100%;
  overflow-y: auto;
}
.group-btn {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin-block: 1px;
  padding: 9px 12px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text);
  font-size: 0.875rem;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}
.group-btn:hover {
  background: var(--app-hover);
}
.group-icon {
  display: inline-flex;
  color: var(--text-muted);
}
.group-label {
  flex: 1;
}
.group-active {
  font-weight: 600;
}
.group-active .group-icon {
  color: var(--brand);
}
.chevron {
  display: inline-flex;
  color: var(--text-muted);
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}
.chevron.open {
  transform: rotate(0deg);
}
.group-links {
  margin: 0 0 4px 18px;
  padding: 0 0 0 8px;
  list-style: none;
  border-inline-start: 1px solid var(--border);
}
.nav-link {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-block: 1px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  color: var(--text);
  font-size: 0.875rem;
  font-weight: 400;
  text-decoration: none;
}
.nav-link:hover {
  background: var(--app-hover);
}
.nav-link.active {
  background: var(--brand-soft);
  color: var(--brand-text);
  font-weight: 500;
}
.nav-link:focus-visible,
.group-btn:focus-visible,
.icon-btn:focus-visible,
.logout-btn:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 1px;
}

/* ---------- Contenido ---------- */
.shell-main {
  padding: calc(var(--header-h) + 32px) 32px 32px calc(var(--sidebar-w) + 32px);
}
.content-container {
  max-width: 1400px;
  margin: 0 auto;
}

.backdrop {
  position: fixed;
  inset: var(--header-h) 0 0 0;
  z-index: 15;
  background: rgba(0, 0, 0, 0.45);
}

/* ---------- Móvil ---------- */
@media (max-width: 767px) {
  .burger {
    display: inline-flex;
  }
  .user-email {
    display: none;
  }
  .shell-nav {
    transform: translateX(-100%);
    transition: transform 0.2s ease;
  }
  .shell-nav.open {
    transform: translateX(0);
  }
  .shell-main {
    padding: calc(var(--header-h) + 16px) 16px 16px;
  }
}
</style>
