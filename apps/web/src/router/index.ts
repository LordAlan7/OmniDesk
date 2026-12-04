import {
  createRouter,
  createWebHistory,
} from 'vue-router'

import { useSessionStore } from '@/stores/session'

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean
    permissions?: string[]
    allPermissions?: string[]
    ticketWorkspace?: boolean
  }
}

const router = createRouter({
  history: createWebHistory(
    import.meta.env.BASE_URL,
  ),

  routes: [
    {
      path: '/login',
      name: 'login',
      component: () =>
        import('@/views/LoginView.vue'),
      meta: { public: true },
    },
    {
      path: '/',
      name: 'dashboard',
      component: () =>
        import('@/views/DashboardView.vue'),
    },
    {
      path: '/support-dashboard',
      name: 'support-dashboard',
      component: () =>
        import('@/views/SupportDashboardView.vue'),
      meta: {
        allPermissions: ['reports:read:global'],
      },
    },
    {
      path: '/my-tickets',
      name: 'my-tickets',
      component: () =>
        import('@/views/MyTicketsView.vue'),
      meta: {
        permissions: ['tickets:read'],
      },
    },
    {
      path: '/my-tickets/:id',
      name: 'my-ticket-detail',
      component: () =>
        import('@/views/MyTicketsView.vue'),
      meta: {
        permissions: ['tickets:read'],
      },
    },
    {
      path: '/knowledge/documents',
      name: 'documents',
      component: () =>
        import('@/views/DocumentsView.vue'),
      meta: {
        permissions: ['knowledge:read'],
      },
    },
    {
      path: '/tickets/new',
      name: 'create-ticket',
      component: () =>
        import('@/views/CreateTicketView.vue'),
      meta: {
        permissions: ['tickets:create'],
      },
    },
    {
      path: '/tickets',
      name: 'tickets',
      component: () =>
        import('@/views/TicketsView.vue'),
      meta: {
        ticketWorkspace: true,
      },
    },
    {
      path: '/tickets/:id',
      name: 'ticket-detail',
      component: () =>
        import('@/views/TicketDetailView.vue'),
      meta: {
        ticketWorkspace: true,
      },
    },
    {
      path: '/inventory/vehicle',
      name: 'inventory-vehicle',
      component: () =>
        import('@/views/InventoryVehicleView.vue'),
      meta: {
        permissions: ['inventory:read'],
      },
    },
    {
      path: '/inventory/parts',
      name: 'inventory-parts',
      component: () =>
        import('@/views/PartsLookupView.vue'),
      meta: {
        permissions: ['inventory:read'],
      },
    },

    // Acceso de administración de usuarios.

{
  path: '/admin/users',
  name: 'admin-users',
  component: () =>
    import('@/views/UsersView.vue'),
  meta: {
    allPermissions: [
      'users:create',
      'users:read:list',
    ],
  },
},


    {
      path: '/ai/assistant',
      name: 'ai-assistant',
      component: () => import('@/views/AiAssistantView.vue'),
      meta: { permissions: ['ai:query'] },
    },
    {
      path: '/ai/sources',
      name: 'ai-sources',
      component: () => import('@/views/AiSourcesView.vue'),
      meta: { permissions: ['ai:sources:read'] },
    },
    {
      path: '/audit',
      name: 'audit',
      component: () =>
        import('@/views/AuditView.vue'),
      meta: {
        permissions: ['audit:read'],
      },
    },
    {
      path: '/users',
      name: 'users',
      component: () =>
        import('@/views/UsersView.vue'),
      meta: {
        permissions: ['users:read:list'],
      },
    },
    {
      path: '/users/new',
      name: 'create-user',
      component: () =>
        import('@/views/CreateUserView.vue'),
      meta: {
        allPermissions: [
          'users:create',
          'users:assign:roles',
        ],
      },
    },
    {
      path: '/users/:id/edit',
      name: 'edit-user',
      component: () =>
        import('@/views/EditUserView.vue'),
      meta: {
        allPermissions: [
          'users:read',
          'users:update',
          'users:assign:roles',
        ],
      },
    },
    {
      path: '/notifications',
      name: 'notifications',
      component: () =>
        import('@/views/NotificationsView.vue'),
      meta: {
        permissions: ['notifications:read:own'],
      },
    },
    {
      path: '/settings',
      name: 'settings',
      component: () =>
        import('@/views/SettingsView.vue'),
    },
    {
      path: '/access-denied',
      name: 'access-denied',
      component: () =>
        import('@/views/AccessDeniedView.vue'),
      meta: {
        public: true,
      },
    },
    {
      path: '/forbidden',
      name: 'forbidden',
      component: () =>
        import('@/views/ForbiddenView.vue'),
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: {
        name: 'dashboard',
      },
    },
  ],
})

router.beforeEach(async (to) => {
  const session = useSessionStore()

  // 1. Si es pública, no hacemos nada (login, access-denied, etc.)
  if (to.meta.public) {
    if (session.isAuthenticated && to.name === 'login') {
      return { name: 'dashboard' }
    }
    return true
  }

  // 2. Si no hay sesión, intentar recuperarla UNA vez
  if (!session.isAuthenticated) {
    await session.restore()
  }

  // 3. Si después de restaurar sigue sin sesión, redirigir al login
  if (!session.isAuthenticated) {
    return {
      name: 'login',
      query: { redirect: to.fullPath },
    }
  }

  // 4. Validar permisos
  if (to.meta.permissions && !session.can(...to.meta.permissions)) {
    return { name: 'forbidden' }
  }

  if (to.meta.allPermissions && !to.meta.allPermissions.every(p => session.can(p))) {
    return { name: 'forbidden' }
  }

  // 5. Validar ticketWorkspace
  if (to.meta.ticketWorkspace) {
    const hasGeneralAccess = session.can('tickets:read:all')
    const isTechnician = session.user?.roles.includes('Technician') === true
    const hasTechnicianAccess = isTechnician && session.can('tickets:read')
    if (!hasGeneralAccess && !hasTechnicianAccess) {
      return { name: 'forbidden' }
    }
  }

  return true
})

export default router
