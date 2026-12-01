'use strict';

async function writeAuditLog(
  runner,
  {
    actorId = null,
    actorName = 'System',
    approvedBy = null,
    action,
    entityType,
    entityId = null,
    summary,
    beforeState = null,
    afterState = null,
    ipAddress = null,
  }
) {
  await runner.query(
    `INSERT INTO audit_logs
      (actor_id, actor_name, approved_by, action, entity_type, entity_id, summary, before_state, after_state, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      actorId || null,
      actorName || 'System',
      approvedBy || null,
      action,
      entityType,
      entityId ? String(entityId) : null,
      summary,
      beforeState ? JSON.stringify(beforeState) : null,
      afterState ? JSON.stringify(afterState) : null,
      ipAddress || null,
    ]
  );
}

module.exports = { writeAuditLog };
