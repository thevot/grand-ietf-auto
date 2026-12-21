import { describe, expect, it } from 'vitest';
import { getVehicleSpecById, loadDialogues, loadVehicleSpecs } from '../src/core/ContentLoader';
import { MissionSpecSchema } from '../src/schemas/mission';
import { RfcEntrySchema } from '../src/schemas/rfc';

describe('Data-driven content validation', () => {
  it('loads and validates all 4 MVP vehicles with clearly distinct performance profiles', () => {
    const vehicles = loadVehicleSpecs();
    expect(vehicles.length).toBe(4);

    const ids = new Set(vehicles.map((v) => v.id));
    expect(ids.size).toBe(vehicles.length);

    for (const v of vehicles) {
      expect(v.driftGrip).toBeGreaterThan(v.normalGrip);
      expect(v.maxSpeed).toBeGreaterThan(v.reverseSpeed);
    }

    const van = getVehicleSpecById('packet-van');
    const tcp = getVehicleSpecById('tcp-classic');
    const udp = getVehicleSpecById('udp-buggy');
    const quic = getVehicleSpecById('quic-gt');

    // Distinct speed hierarchy: Packet Van < TCP Classic < UDP Buggy < QUIC GT
    expect(van.maxSpeed).toBeLessThan(tcp.maxSpeed);
    expect(tcp.maxSpeed).toBeLessThan(udp.maxSpeed);
    expect(udp.maxSpeed).toBeLessThan(quic.maxSpeed);

    // Distinct acceleration hierarchy
    expect(van.acceleration).toBeLessThan(tcp.acceleration);
    expect(tcp.acceleration).toBeLessThan(udp.acceleration);
    expect(udp.acceleration).toBeLessThan(quic.acceleration);

    // Distinct steering agility & drift personality
    expect(udp.turnRate).toBeGreaterThan(tcp.turnRate);
    expect(tcp.turnRate).toBeGreaterThan(van.turnRate);
    expect(udp.normalGrip).toBeGreaterThan(tcp.normalGrip); // UDP tail-happy
    expect(van.normalGrip).toBeLessThan(tcp.normalGrip); // Van planted & heavy
    expect(van.maxIntegrity).toBeGreaterThan(tcp.maxIntegrity);
  });

  it('loads and validates all NPC & landmark dialogues from JSON', () => {
    const dialogues = loadDialogues();
    expect(dialogues.citizen.length).toBeGreaterThanOrEqual(4);
    expect(dialogues.engineer.length).toBeGreaterThanOrEqual(4);
    expect(dialogues.legacy.length).toBeGreaterThanOrEqual(4);
    expect(dialogues.dnsLookups.length).toBeGreaterThanOrEqual(4);
    expect(dialogues.cafe418.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces safe rfc-editor.org URLs in RfcEntrySchema', () => {
    const valid = RfcEntrySchema.safeParse({
      number: 1149,
      title: 'IP over Avian Carriers',
      category: 'April 1st Humor',
      year: 1990,
      shortSummary: 'Transmitting Internet datagrams via homing pigeons.',
      inGameConnection: 'Meet the courier pigeon in Packet Park.',
      technicalNote: 'Experimental April 1st RFC written by D. Waitzman.',
      url: 'https://www.rfc-editor.org/rfc/rfc1149',
    });
    expect(valid.success).toBe(true);

    const unsafe = RfcEntrySchema.safeParse({
      number: 1149,
      title: 'XSS test',
      category: 'April 1st Humor',
      year: 1990,
      shortSummary: 'Test',
      inGameConnection: 'Test',
      technicalNote: 'Test',
      url: 'javascript:alert(1)',
    });
    expect(unsafe.success).toBe(false);
  });

  it('validates BCP 14 mission schema with MUST, SHOULD, and MAY objectives', () => {
    const parsed = MissionSpecSchema.safeParse({
      id: 'special-delivery',
      code: 'MISSION 003',
      title: 'Special Delivery',
      concept: 'HTTP Semantics',
      description: 'Deliver a package to 418 Cafe.',
      objectives: [
        { id: 'o1', level: 'MUST', type: 'interact_spot', label: 'Deliver the package', target: 'cafe_418' },
        { id: 'o2', level: 'SHOULD', type: 'avoid_damage', label: 'Avoid damaging the package', threshold: 35 },
        { id: 'o3', level: 'MAY', type: 'visit_district', label: 'Take the scenic route', target: 'packet-park' },
      ],
      reward: 250,
      unlocksRfc: [2119, 8174],
    });
    expect(parsed.success).toBe(true);
  });
});
