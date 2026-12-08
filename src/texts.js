// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widgets (src/widgets.js):
// connection status, errors, the connection report, the messages of the PoE
// commands. Four languages, the four of the Gladys interface; German says
// "du", Spanish "usted". test/i18n.test.js checks every table. Product names
// (NETGEAR, PoE) stay as is.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './netgear/errors.js';

/**
 * An error shown in red by Gladys, with its message in the four languages
 * (Gladys shows in green what a handler returns, in red what it throws).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const LANGUAGE_FALLBACK = 'en';
export const LANGS = ['en', 'fr', 'de', 'es'];

export const pick = (text, language) => text?.[language] ?? text?.[LANGUAGE_FALLBACK] ?? '';

/** A four-language object, each built by `fn(language)`. */
export const inEvery = (fn) =>
  Object.fromEntries(LANGS.map((language) => [language, fn(language)]));

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noSwitch: {
    en: 'Enter the address and the password of your switches in the configuration.',
    fr: "Saisissez l'adresse et le mot de passe de vos switchs dans la configuration.",
    de: 'Gib die Adresse und das Passwort deiner Switches in der Konfiguration ein.',
    es: 'Introduzca la dirección y la contraseña de sus switches en la configuración.',
  },
  invalidHosts: {
    en: (list) => `Address not understood: ${list} (e.g. 192.168.1.20)`,
    fr: (list) => `Adresse incomprise : ${list} (ex. 192.168.1.20)`,
    de: (list) => `Adresse nicht verstanden: ${list} (z. B. 192.168.1.20)`,
    es: (list) => `Dirección no válida: ${list} (p. ej. 192.168.1.20)`,
  },
  noPassword: {
    en: (list) => `No password for ${list}: fill in the password of its group.`,
    fr: (list) => `Pas de mot de passe pour ${list} : renseignez celui de son groupe.`,
    de: (list) => `Kein Passwort für ${list}: Gib das Passwort seiner Gruppe ein.`,
    es: (list) => `Sin contraseña para ${list}: introduzca la de su grupo.`,
  },
  connecting: {
    en: 'Connecting to the switches…',
    fr: 'Connexion aux switchs…',
    de: 'Verbindung zu den Switches…',
    es: 'Conectando con los switches…',
  },
};

// One short explanation per error kind (src/netgear/errors.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the switch does not answer at this address',
    fr: 'le switch ne répond pas à cette adresse',
    de: 'der Switch antwortet unter dieser Adresse nicht',
    es: 'el switch no responde en esta dirección',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'password refused by the switch',
    fr: 'mot de passe refusé par le switch',
    de: 'Passwort vom Switch abgelehnt',
    es: 'contraseña rechazada por el switch',
  },
  [ERROR_KINDS.SESSIONS]: {
    en: 'too many sessions open: log out of its web interface',
    fr: 'trop de sessions ouvertes : déconnectez-vous de son interface web',
    de: 'zu viele Sitzungen offen: Melde dich von seiner Weboberfläche ab',
    es: 'demasiadas sesiones abiertas: cierre la sesión de su interfaz web',
  },
  [ERROR_KINDS.UNSUPPORTED]: {
    en: 'model or firmware not supported (see the documentation)',
    fr: 'modèle ou firmware non pris en charge (voir la documentation)',
    de: 'Modell oder Firmware nicht unterstützt (siehe Dokumentation)',
    es: 'modelo o firmware no compatible (consulte la documentación)',
  },
  [ERROR_KINDS.SETTING_UNREAD]: {
    en: 'power limit of the port not read on the switch: command not sent',
    fr: 'limite de puissance du port illisible sur le switch : commande non envoyée',
    de: 'Leistungsgrenze des Ports am Switch nicht lesbar: Befehl nicht gesendet',
    es: 'límite de potencia del puerto ilegible en el switch: orden no enviada',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer from the switch, see the logs',
    fr: 'réponse inattendue du switch, voir les logs',
    de: 'unerwartete Antwort des Switches, sieh in den Protokollen nach',
    es: 'respuesta inesperada del switch, consulte los registros',
  },
};

// The "Test the connection" report, one line per switch.
export const REPORT_TEXT = {
  en: {
    ok: (name, address, model, firmware, up, total) =>
      `${name} (${address}): ${model}, firmware ${firmware}, ${up} of ${total} ports up.`,
    poe: (watts, count) => `PoE: ${watts} W on ${count} ports.`,
    failed: (address, reason) => `${address}: ${reason}.`,
    control: 'PoE control allowed.',
  },
  fr: {
    ok: (name, address, model, firmware, up, total) =>
      `${name} (${address}) : ${model}, firmware ${firmware}, ${up} ports actifs sur ${total}.`,
    poe: (watts, count) => `PoE : ${watts} W sur ${count} ports.`,
    failed: (address, reason) => `${address} : ${reason}.`,
    control: 'Commande du PoE autorisée.',
  },
  de: {
    ok: (name, address, model, firmware, up, total) =>
      `${name} (${address}): ${model}, Firmware ${firmware}, ${up} von ${total} Ports aktiv.`,
    poe: (watts, count) => `PoE: ${watts} W an ${count} Ports.`,
    failed: (address, reason) => `${address}: ${reason}.`,
    control: 'PoE-Steuerung erlaubt.',
  },
  es: {
    ok: (name, address, model, firmware, up, total) =>
      `${name} (${address}): ${model}, firmware ${firmware}, ${up} de ${total} puertos activos.`,
    poe: (watts, count) => `PoE: ${watts} W en ${count} puertos.`,
    failed: (address, reason) => `${address}: ${reason}.`,
    control: 'Control del PoE permitido.',
  },
};

// The PoE commands (device feature, scene actions, widget button).
export const ACTION_TEXT = {
  controlDisabled: {
    en: 'PoE control is off: tick "Allow PoE control" in the configuration of the integration.',
    fr: "La commande du PoE est désactivée : cochez « Autoriser la commande du PoE » dans la configuration de l'intégration.",
    de: 'Die PoE-Steuerung ist aus: Aktiviere „PoE-Steuerung erlauben“ in der Konfiguration der Integration.',
    es: 'El control del PoE está desactivado: marque «Permitir el control del PoE» en la configuración de la integración.',
  },
  badState: {
    en: 'PoE state not understood: "on" or "off".',
    fr: 'État du PoE incompris : « on » ou « off ».',
    de: 'PoE-Zustand nicht verstanden: „on“ oder „off“.',
    es: 'Estado del PoE no válido: «on» u «off».',
  },
  readOnly: {
    en: 'Read only: only the PoE of a port can be controlled.',
    fr: "Lecture seule : seul le PoE d'un port peut être commandé.",
    de: 'Nur lesend: Nur das PoE eines Ports kann gesteuert werden.',
    es: 'Solo lectura: solo se puede controlar el PoE de un puerto.',
  },
  unknownSwitch: {
    en: 'Switch not found: choose a switch added to Gladys.',
    fr: 'Switch introuvable : choisissez un switch ajouté à Gladys.',
    de: 'Switch nicht gefunden: Wähle einen in Gladys hinzugefügten Switch.',
    es: 'Switch no encontrado: elija un switch añadido a Gladys.',
  },
  notPoe: {
    en: (port) => `Port ${port} of this switch has no PoE.`,
    fr: (port) => `Le port ${port} de ce switch n'a pas de PoE.`,
    de: (port) => `Port ${port} dieses Switches hat kein PoE.`,
    es: (port) => `El puerto ${port} de este switch no tiene PoE.`,
  },
  notRead: {
    en: 'The switch has not been read yet: try again in a minute.',
    fr: "Le switch n'a pas encore été lu : réessayez dans une minute.",
    de: 'Der Switch wurde noch nicht gelesen: Versuche es in einer Minute erneut.',
    es: 'El switch aún no se ha leído: inténtelo de nuevo en un minuto.',
  },
  failed: {
    en: (name, reason) => `${name}: ${reason}.`,
    fr: (name, reason) => `${name} : ${reason}.`,
    de: (name, reason) => `${name}: ${reason}.`,
    es: (name, reason) => `${name}: ${reason}.`,
  },
  poeOn: {
    en: (name, port) => `${name}: PoE of port ${port} turned on.`,
    fr: (name, port) => `${name} : PoE du port ${port} allumé.`,
    de: (name, port) => `${name}: PoE von Port ${port} eingeschaltet.`,
    es: (name, port) => `${name}: PoE del puerto ${port} encendido.`,
  },
  poeOff: {
    en: (name, port) => `${name}: PoE of port ${port} turned off.`,
    fr: (name, port) => `${name} : PoE du port ${port} coupé.`,
    de: (name, port) => `${name}: PoE von Port ${port} ausgeschaltet.`,
    es: (name, port) => `${name}: PoE del puerto ${port} apagado.`,
  },
  cycled: {
    en: (name, port) => `${name}: port ${port} restarted (PoE cut for a moment).`,
    fr: (name, port) => `${name} : port ${port} redémarré (PoE coupé un instant).`,
    de: (name, port) => `${name}: Port ${port} neu gestartet (PoE kurz unterbrochen).`,
    es: (name, port) => `${name}: puerto ${port} reiniciado (PoE cortado un momento).`,
  },
};
