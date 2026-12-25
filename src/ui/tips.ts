/**
 * Loading-screen / main-menu tips. Each one is a small joke that also teaches a real Internet fact.
 * Add a line here (or open a "Request for Chaos" issue) to extend the rotation.
 */
export const MENU_TIPS: readonly string[] = [
  'It is always DNS.',
  'Be conservative in what you send, liberal in what you accept. (Postel\'s law, RFC 761)',
  'MUST means MUST. SHOULD means "you had better have a good reason". MAY means "go wild". (RFC 2119)',
  'A 418 error means the teapot refuses to brew coffee. It has been that way since 1998. (RFC 2324)',
  'A 301 Motel moved permanently. Update your bookmarks.',
  'Rough consensus and running code. Nobody votes at the IETF, they hum.',
  'TCP is the careful friend who confirms every message. UDP just sends it and hopes.',
  'A packet with TTL 0 is a packet that has had a very long day.',
  'The Packet Van is slow, but it never drops your payload.',
  'Pigeons can carry IP datagrams. Latency is only a little high. (RFC 1149)',
  'The IPv6 address space is big enough to give every grain of sand its own address. Nobody will believe you.',
  '404: the street you are looking for could not be found. Check Downtown alleys.',
  'Handbrake plus throttle plus steering equals a powerslide. Drift points are chaos points.',
  'Ringing phone booths hold new drafts. Answer them with [{interact}].',
  'The 503 Garage charges $50 to repair and respray your car, and repairs it for free if you cannot pay.',
  'Stop the car and press {repair} for a roadside repair: $10 to $60, depending on the damage.',
  'Network Enforcement cannot arrest you at one star. Do not push your luck at two.',
  'Swimming is slow. Cars do not swim at all. Stay on the pier.',
  'Hold {sprint} to run, but remember that stamina is a finite resource, like IPv4 addresses.',
];

export function pickMenuTip(rng: () => number = Math.random): string {
  const idx = Math.floor(rng() * MENU_TIPS.length) % MENU_TIPS.length;
  return MENU_TIPS[idx] ?? MENU_TIPS[0]!;
}
