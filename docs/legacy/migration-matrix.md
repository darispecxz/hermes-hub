# Matriz de migración

| Componente antiguo | Archivo origen | Responsabilidad | Decisión | Motivo | Pruebas requeridas |
|---|---|---|---|---|---|
| Capas Domain/Application/Infrastructure | ambas soluciones | Separación de dependencias | Reimplementar | Patrón útil; C# no reutilizable | reglas de importación y unitarias |
| Servicio Meta saliente | `WhatsAppService.cs` | texto, templates, imágenes | Reimplementar | acoplado a Meta | contrato de proveedor Meta |
| Interfaz WhatsApp | `IWhatsAppService.cs` | puerto de mensajería | Reemplazar | contrato específico de Meta | contrato común Evolution/Meta/Mock |
| Validación HMAC | `SignatureValidatorService.cs` | autenticidad del webhook | Reimplementar | comportamiento correcto | firmas válidas/inválidas |
| Verificación webhook | `ValidateWebhookUseCase.cs` | handshake Meta | Reimplementar | conservar conducta | casos GET |
| Procesamiento de eventos | `WhatsAppWebhookService.cs` | inbox, contactos, estados, adjuntos | Reimplementar | buen inventario, persistencia no robusta | duplicados, orden, recuperación |
| Estrategia de procesadores | `IMessageProcessor`, `TextMessageProcessor` | extensión por tipo | Reutilizar como patrón | ya separa por tipo | enrutamiento por tipo |
| Entidades Message/Contact/Conversation | Domain Entities | trazabilidad básica | Reimplementar | faltan application/account/provider | modelo Prisma y migraciones |
| `ApiRequest` | ambas soluciones | auditoría HTTP | Reimplementar parcialmente | no protege contenido sensible | redacción y auditoría |
| Webhook ASP.NET | `WhatsAppWebhookController.cs` | receptor duplicado | Eliminar del diseño | no valida firma; duplicación | cobertura del nuevo endpoint |
| Azure Function | `HermesHub.Functions` | host de webhook | No migrar | nuevo runtime es NestJS worker/API | e2e NestJS |
| Chatbot negocio | `TextMessageProcessor.cs` | respuesta conversacional | No migrar | no existe lógica | nuevos flujos aprobados |
