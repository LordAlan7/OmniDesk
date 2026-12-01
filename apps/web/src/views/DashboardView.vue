<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import PageHeader from '@/components/PageHeader.vue'
import type { IconName } from '@/components/icons'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()

// NFR-006: acceso al listado de tickets según el rol.
const canOpenTickets = computed(
  () =>
    session.can('tickets:read:all') ||
    (session.user?.roles.includes('Technician') === true && session.can('tickets:read')),
)

interface Opcion {
  titulo: string
  descripcion: string
  ruta: string
  icono: IconName
  visible: boolean
}

// NFR-006: mostrar únicamente los accesos permitidos.
const opciones = computed<Opcion[]>(() =>
  (
    [
      {
        titulo: 'Crear ticket',
        descripcion: 'Reporta un problema o solicita soporte.',
        ruta: '/tickets/new',
        icono: 'plus',
        visible: session.can('tickets:create'),
      },
      {
        titulo: 'Mis tickets',
        descripcion: 'Consulta el seguimiento de tus solicitudes.',
        ruta: '/my-tickets',
        icono: 'ticket',
        visible: session.can('tickets:read'),
      },
      {
        titulo: 'Consultar tickets',
        descripcion: 'Consulta los tickets que puedes atender o supervisar.',
        ruta: '/tickets',
        icono: 'list',
        visible: canOpenTickets.value,
      },
      {
        titulo: 'Panel de soporte',
        descripcion: 'Consulta estadísticas, estados y carga de trabajo de los técnicos.',
        ruta: '/support-dashboard',
        icono: 'chart',
        visible: session.can('reports:read:global'),
      },
      {
        titulo: 'Gestión de usuarios',
        descripcion: 'Consulta las cuentas registradas.',
        ruta: '/users',
        icono: 'users',
        visible: session.can('users:read:list'),
      },
      {
        titulo: 'Asistente técnico',
        descripcion: 'Consulta recomendaciones de diagnóstico con apoyo de IA.',
        ruta: '/ai/assistant',
        icono: 'robot',
        visible: session.can('ai:query'),
      },
      {
        titulo: 'Fuentes autorizadas para IA',
        descripcion: 'Aprueba o retira las fuentes que puede usar el asistente.',
        ruta: '/ai/sources',
        icono: 'database',
        visible: session.can('ai:sources:read'),
      },
      {
        titulo: 'Auditoría',
        descripcion: 'Consulta el registro de acciones relevantes.',
        ruta: '/audit',
        icono: 'audit',
        visible: session.can('audit:read'),
      },
      {
        titulo: 'Biblioteca de documentos',
        descripcion: 'Consulta los documentos de conocimiento.',
        ruta: '/knowledge/documents',
        icono: 'book',
        visible: session.can('knowledge:read'),
      },
    ] satisfies Opcion[]
  ).filter((o) => o.visible),
)
</script>

<template>
  <main class="dashboard">
    <PageHeader title="Resumen general" description="Bienvenido a OmniDesk. Selecciona la tarea que deseas realizar." />

    <section class="welcome app-card">
      <div>
        <h2 data-testid="dashboard-title">Hola, {{ session.user?.name }}</h2>
        <p class="roles">
          Rol(es):
          <span data-testid="dashboard-roles">{{ session.user?.roles.join(', ') }}</span>
        </p>
      </div>
    </section>

    <section aria-labelledby="acciones-titulo">
      <h3 id="acciones-titulo" class="section-title">Accesos principales</h3>

      <div v-if="opciones.length > 0" class="opciones-grid">
        <RouterLink v-for="o in opciones" :key="o.ruta" :to="o.ruta" class="opcion-card">
          <div class="opcion-top">
            <span class="opcion-icon"><AppIcon :name="o.icono" :size="20" /></span>
            <span class="opcion-arrow"><AppIcon name="arrow" :size="16" /></span>
          </div>
          <h4>{{ o.titulo }}</h4>
          <p>{{ o.descripcion }}</p>
        </RouterLink>
      </div>

      <p v-else class="sin-opciones" role="status">
        Tu cuenta no tiene accesos disponibles. Contacta al administrador si necesitas permisos.
      </p>
    </section>
  </main>
</template>

<style scoped>
.welcome {
  margin-bottom: 32px;
  padding: 20px 24px;
}
.welcome h2 {
  margin: 0 0 4px;
  font-size: 1.25rem;
}
.roles {
  margin: 0;
  font-size: 0.875rem;
  color: var(--text-muted);
}
.section-title {
  margin: 0 0 16px;
  font-size: 1rem;
}
.opciones-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 16px;
}
.opcion-card {
  display: block;
  padding: 20px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  color: inherit;
  text-decoration: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.opcion-card:hover {
  border-color: var(--brand-border);
  box-shadow: var(--shadow-md);
}
.opcion-card:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.opcion-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
}
.opcion-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: var(--radius-md);
  background: var(--brand-soft);
  color: var(--brand-text);
}
.opcion-arrow {
  display: inline-flex;
  color: var(--text-muted);
}
.opcion-card h4 {
  margin: 0 0 6px;
  font-size: 0.9375rem;
}
.opcion-card p {
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.5;
  color: var(--text-muted);
}
.sin-opciones {
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text-muted);
}
</style>
