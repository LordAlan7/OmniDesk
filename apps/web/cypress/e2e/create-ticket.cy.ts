describe('FR-003 - Creación de Tickets de Soporte', () => {
  const uniqueTitle = `Ticket de Prueba ${Date.now()}`;

  beforeEach(() => {
    // Iniciamos sesión como empleado
    cy.visit('/login');
    cy.get('#email').type('employee@company.com');
    cy.get('#password').type('ChangeMe123!', { log: false });
    cy.get('button[type="submit"]').click();
    cy.location('pathname').should('not.eq', '/login');
  });

  it('llena el formulario, crea el ticket y muestra la confirmación', () => {
    // Navegamos a la creación de tickets
    cy.visit('/tickets/new');

    // Intentamos enviar vacío para probar validación
    cy.get('button[type="submit"]').click();
    cy.contains('La descripción es obligatoria.').should('be.visible');

    // Llenamos los campos
    cy.get('#title').type(uniqueTitle);
    cy.get('#description').type('No puedo acceder al sistema de reportes, me da error 500.');
    cy.get('#categoryId').select(1); // Seleccionamos la primera categoría
    cy.get('#storeLocation').type('Sucursal Norte');
    cy.get('#motorcycleModel').type('Italika Vortox');

    // Interceptamos la llamada a la API para esperar la respuesta
    cy.intercept('POST', '**/api/v1/tickets').as('createTicket');
    cy.get('button[type="submit"]').click();

    // Verificamos que se haya llamado a la API
    cy.wait('@createTicket').its('response.statusCode').should('eq', 201);

    // Verificamos la pantalla de éxito
    cy.contains('¡Ticket creado con éxito!').should('be.visible');
    cy.contains('#TK-').should('be.visible');
  });

  it('con la categoría Otro pide el sistema afectado y su detalle', () => {
    cy.visit('/tickets/new');

    cy.get('#title').type(`Ticket Otro ${Date.now()}`);
    cy.get('#description').type('Se activa la alarma sola cuando la moto está estacionada.');
    cy.get('#storeLocation').type('Sucursal Norte');
    cy.get('#motorcycleModel').type('Italika Vortox');

    // Las demás categorías no muestran el campo.
    cy.get('#categoryId').select('Garantía');
    cy.get('[data-testid="problem-area"]').should('not.exist');

    cy.get('#categoryId').select('Otro');
    cy.get('button[type="submit"]').click();
    cy.contains('Selecciona el sistema afectado de la motocicleta.').should('be.visible');

    cy.get('#problemArea').select('Otro');
    cy.get('button[type="submit"]').click();
    cy.contains('Describe brevemente el sistema afectado.').should('be.visible');

    cy.get('#problemAreaDetail').type('Alarma');
    cy.intercept('POST', '**/api/v1/tickets').as('createOtro');
    cy.get('button[type="submit"]').click();

    cy.wait('@createOtro').then(({ request, response }) => {
      expect(request.body).to.include({ problemArea: 'Otro', problemAreaDetail: 'Alarma' });
      expect(response?.statusCode).to.eq(201);
      expect(response?.body.data.problemArea).to.eq('Otro');
    });
  });

it('verifica que el ticket aparezca en Mis tickets', () => {
  // Simulamos una pantalla de escritorio
  cy.viewport(1366, 768);

  // Esperamos la respuesta del backend
  cy.intercept('GET', '**/api/v1/me/tickets*')
    .as('misTickets');

  cy.visit('/my-tickets');

  cy.wait('@misTickets')
    .its('response.statusCode')
    .should('eq', 200);

  // Verificamos la tabla de escritorio
  cy.get('.table-wrap')
    .should('be.visible');

  // Buscamos el título dentro de la tabla visible
  cy.get('.table-wrap')
    .contains(uniqueTitle)
    .scrollIntoView()
    .should('be.visible');
});



});