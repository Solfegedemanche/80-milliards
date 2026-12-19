// Bus d'événements du match. Les modules (statistiques, évaluation,
// commentaire, interface) s'y abonnent sans dépendre les uns des autres.

export class EventBus {
  constructor() { this.handlers = new Map(); this.log = []; }
  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) {
    const list = this.handlers.get(type);
    if (list) this.handlers.set(type, list.filter((f) => f !== fn));
  }
  emit(ev) {
    this.log.push(ev);
    for (const fn of this.handlers.get(ev.type) || []) fn(ev);
    for (const fn of this.handlers.get('*') || []) fn(ev);
  }
}
