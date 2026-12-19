// Entités d'exécution : joueur, équipe, ballon.
import { PITCH } from '../core/constants.js';
import { role } from '../tactics/roles.js';
import { DEFAULT_TEAM_INSTRUCTIONS } from '../tactics/instructions.js';
import { getFormation } from '../tactics/formations.js';
import { completeAttrs } from './attrs.js';

export class Player {
  constructor(data, team, slot, index) {
    this.id = `${team.side}${index}`;
    this.index = index;
    this.name = data.name;
    this.number = data.number;
    this.attrs = completeAttrs(data.attrs);
    // Pied fort (V1.2) : fourni par le profil, sinon déduit du couloir.
    this.foot = data.foot || (/^L(B|W|M|WB)$/.test(slot.id) && index % 3 !== 0 ? 'gauche' : index % 5 === 0 ? 'gauche' : 'droit');
    this.team = team;
    this.slot = slot;
    this.role = role(slot.role);
    this.isGK = slot.line === 'G';
    this.pos = { x: 0, y: 0 };
    this.prev = { x: 0, y: 0 };
    this.vel = { x: 0, y: 0 };
    this.facing = 0;
    this.stamina = 1;
    this.target = null;
    this.pace = 'jog';
    this.now = 0;
    this.hasBall = false;
    this.stunUntil = -1;
    this.tackleCdUntil = -1;
    this.touchCdUntil = -1;
    this.controlUntil = -1;   // délai de prise de balle (premier contrôle)
    this.nextThink = 0;
    this.nextOnBall = 0;
    this.runUntil = -1;       // appel en profondeur en cours
    this.diveUntil = -1;      // plongeon du gardien
    this.punchUntil = -1;     // sortie aux poings demandée (gardien incarné)
    this.speedMul = 1;
    this.yellow = 0;
    this.sentOff = false;
    this.intent = null;       // surcharge de comportement (contrôle humain)
    this.assignment = null;   // affectation défensive courante
    this.mentality = null;    // mentalité individuelle (null = collectif)
    this.tightMarking = false;
    this.controller = null;
  }
  get active() { return !this.sentOff; }
  a(k) { return this.attrs[k] / 100; }
}

export class Team {
  constructor({ club, squad, side, formationId, instructions }) {
    this.club = club;
    this.name = club.name;
    this.short = club.short;
    this.colors = club.colors;
    this.side = side; // 'H' | 'A'
    this.index = side === 'H' ? 0 : 1;
    this.dir = side === 'H' ? 1 : -1;
    this.formation = getFormation(formationId || club.formation);
    this.instructions = { ...DEFAULT_TEAM_INSTRUCTIONS, ...(club.instructions || {}), ...(instructions || {}) };
    this.players = this.formation.slots.map((slot, i) => {
      const data = squad.find((p) => p.slotId === slot.id) || squad[i];
      return new Player(data, this, slot, i);
    });
    this.opponent = null;
    // Cache tactique recalculé régulièrement
    this.tac = { lineU: 30, offsideU: 70, nextUpdate: 0 };
  }
  get active() { return this.players.filter((p) => !p.sentOff); }
  get outfield() { return this.players.filter((p) => !p.sentOff && !p.isGK); }
  get gk() { return this.players.find((p) => p.isGK && !p.sentOff) || null; }
  bySlot(id) { return this.players.find((p) => p.slot.id === id) || null; }
}

export class Ball {
  constructor() {
    this.x = PITCH.L / 2; this.y = PITCH.W / 2; this.z = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.prev = { x: this.x, y: this.y, z: 0 };
    this.owner = null;
    this.lastTouch = null;
    this.inHands = false;
    this.dead = false;
    this.flight = null;   // dernière frappe : {kind, from, team, intended, t0, ...}
    this.bounces = 0;
  }
  get pos() { return { x: this.x, y: this.y }; }
  get speed() { return Math.hypot(this.vx, this.vy); }
  place(x, y) {
    this.x = x; this.y = y; this.z = 0; this.vx = 0; this.vy = 0; this.vz = 0;
    this.owner = null; this.inHands = false; this.flight = null;
  }
}
