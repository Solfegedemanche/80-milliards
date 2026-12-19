// Commentaire en français, construit uniquement à partir des événements du moteur.
// Le module ne décide rien : il raconte ce que la simulation a produit.

const last = (p) => (p ? p.name.split(' ').slice(-1)[0] : '?');
/** Minute affichée façon football (45+2', 90+1'). */
export const minute = (t, half = 2) => {
  const m = Math.floor(t) + 1;
  if (half === 1 && m > 45) return `45+${m - 45}'`;
  if (m > 90) return `90+${m - 90}'`;
  return `${m}'`;
};

/**
 * Crée un commentateur abonné au bus d'événements.
 * @param {Match} match
 * @param {object} opts  humanId : identifiant du joueur incarné ; onLine(line) : rappel
 */
export function createCommentary(match, { humanId = null, onLine = () => {} } = {}) {
  const lines = [];
  let lastShot = null;
  const push = (e, text, kind = 'info', important = false) => {
    const line = { t: e.t ?? match.clock(), clock: minute(e.t ?? match.clock(), match.half), text, kind, important };
    lines.push(line);
    onLine(line);
  };
  const isMe = (p) => p && p.id === humanId;
  const who = (p) => (isMe(p) ? 'Vous' : last(p));

  match.events.on('*', (e) => {
    switch (e.type) {
      case 'kickoff':
        if (e.half === 1 && match.time < 2) push(e, `Coup d’envoi ! ${match.teams[0].name} – ${match.teams[1].name}.`, 'info', true);
        else if (e.half === 2 && match.halfElapsed < 2) push(e, 'C’est reparti pour la seconde période.', 'info', true);
        break;
      case 'shot': {
        lastShot = e;
        const xg = e.xg || 0;
        const adj = xg > 0.3 ? 'énorme occasion' : xg > 0.12 ? 'belle occasion' : e.header ? 'tête' : 'frappe';
        push(e, `${who(e.player)} (${e.player.team.short}) : ${adj}${e.header && adj !== 'tête' ? ' de la tête' : ''}…`, 'chance', xg > 0.12);
        break;
      }
      case 'save':
        push(e, e.caught ? `${last(e.player)} capte sans trembler.` : `Parade de ${last(e.player)} !`, 'chance');
        break;
      case 'block':
        push(e, `${who(e.player)} contre la frappe !`, isMe(e.player) ? 'you' : 'info');
        break;
      case 'goal': {
        const sc = match.score;
        const scorer = e.ownGoal ? `${last(e.scorer)} contre son camp` : who(e.scorer);
        const ast = e.assist ? `, sur une passe de ${who(e.assist)}` : '';
        push(e, `BUT ! ${scorer}${ast}. ${match.teams[0].short} ${sc[0]} – ${sc[1]} ${match.teams[1].short}`, 'goal', true);
        break;
      }
      case 'card':
        push(e, `${e.color === 'red' ? (e.second ? 'Second jaune et carton rouge' : 'Carton rouge') : 'Carton jaune'} pour ${who(e.player)} (${e.player.team.short}).`, 'card', true);
        break;
      case 'penalty_awarded':
        push(e, `Penalty pour ${e.team.short} ! Faute de ${who(e.offender)} sur ${last(e.victim)}.`, 'card', true);
        break;
      case 'offside':
        push(e, `Hors-jeu de ${who(e.player)}.`);
        break;
      case 'restart':
        if (e.kind === 'corner') push(e, `Corner pour ${e.team.short}.`);
        break;
      case 'foul':
        if (isMe(e.player) || isMe(e.victim)) push(e, isMe(e.player) ? 'Vous commettez une faute.' : `Faute de ${last(e.player)} sur vous.`, 'you');
        break;
      case 'tackle':
        if (isMe(e.player)) push(e, e.won ? 'Tacle parfait, vous récupérez le ballon !' : 'Votre tacle ne trouve que le vide.', 'you', true);
        break;
      case 'dribble':
        if (e.defender && isMe(e.defender)) push(e, e.success ? `${last(e.player)} vous efface d’un crochet.` : `Vous ne vous laissez pas éliminer par ${last(e.player)}.`, 'you', true);
        else if (isMe(e.player) && e.success) push(e, `Vous éliminez ${last(e.defender)} !`, 'you', true);
        break;
      case 'interception':
        if (isMe(e.player)) push(e, 'Bonne lecture : interception.', 'you');
        else if (isMe(e.from)) push(e, `Votre passe est interceptée par ${last(e.player)}.`, 'you');
        break;
      case 'pass_complete':
        if (isMe(e.player) && e.kind === 'cross') push(e, `Votre centre trouve ${last(e.receiver)} !`, 'you', true);
        break;
      case 'call_response':
        if (isMe(e.player)) {
          if (e.status === 'accepted') push(e, `Demande acceptée : ${e.reason}`, 'good');
          else if (e.status === 'refused') push(e, `Demande refusée — ${e.reason}`, 'bad');
          else push(e, `Demande expirée — ${e.reason}`, 'info');
        }
        break;
      case 'call_result':
        if (isMe(e.player)) push(e, e.text, e.result === 'received' ? 'good' : 'bad', e.result === 'intercepted');
        break;
      case 'rating_note':
        if (isMe(e.player) && e.offBall) push(e, `${e.delta > 0 ? '+' : '−'}${Math.abs(e.delta).toFixed(2).replace('.', ',')} · ${e.text}`, e.delta > 0 ? 'good' : 'bad');
        break;
      case 'situation_outcome':
        if (isMe(e.player) && !e.neutral) push(e, e.text, e.good === null ? 'info' : e.good ? 'good' : 'bad');
        break;
      case 'halftime': {
        const sc = e.score;
        push(e, `Mi-temps : ${match.teams[0].short} ${sc[0]} – ${sc[1]} ${match.teams[1].short}.`, 'info', true);
        break;
      }
      case 'fulltime': {
        const sc = e.score;
        push(e, `${e.abandoned ? 'Match arrêté' : 'Coup de sifflet final'} : ${match.teams[0].short} ${sc[0]} – ${sc[1]} ${match.teams[1].short}.`, 'info', true);
        break;
      }
      default:
        break;
    }
  });
  return { lines };
}
