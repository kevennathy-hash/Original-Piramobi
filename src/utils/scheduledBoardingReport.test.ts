import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPickupMapUrls,
  buildScheduledBoardingReport,
  extractPickupNeighborhood,
  formatScheduledBoardingReportWhatsAppText,
} from './scheduledBoardingReport';
import type { ScheduledTrip, ScheduledTripBooking, ScheduledTripTicket } from '../types';

function makeTrip(overrides: Partial<ScheduledTrip> = {}): ScheduledTrip {
  return {
    id: 'sch_report_1',
    driverId: 'driver_1',
    driverName: 'Carlos Eduardo',
    vehicleType: 'van',
    vehicleInfo: {
      vehicleType: 'van',
      brand: 'Renault',
      model: 'Master',
      color: 'Branca',
      plate: 'PIR9F22',
      year: 2024,
    },
    originCity: 'Pirapemas - MA',
    destinationCity: 'São Luís - MA',
    departureDate: '2026-12-12',
    departureTime: '08:00',
    departureTimestamp: Date.UTC(2026, 11, 12, 11, 0, 0, 0),
    departureLocation: 'Praça da Matriz',
    pricePerSeat: 75,
    totalSeats: 15,
    availableSeats: 9,
    blockedSeatNumbers: [1, 2],
    seatStatuses: {
      '1': 'blocked',
      '2': 'blocked',
      '3': 'validated',
      '4': 'reserved',
      '5': 'reserved',
      '6': 'validated',
    },
    status: 'in_progress',
    reservationsClosed: true,
    createdAt: '2026-12-10T12:00:00.000Z',
    updatedAt: '2026-12-12T11:00:00.000Z',
    ...overrides,
  };
}

function makeBooking(overrides: Partial<ScheduledTripBooking> = {}): ScheduledTripBooking {
  return {
    id: 'bkg_1',
    tripId: 'sch_report_1',
    driverId: 'driver_1',
    passengerId: 'pax_1',
    passengerName: 'Ana Clara',
    passengerPhone: '(98) 99123-4567',
    pickupAddress: 'Rua Principal, 120 - Centro, Pirapemas - MA',
    pickupReference: 'Em frente à farmácia',
    dropoffLocation: 'Terminal Rodoviário de São Luís',
    seatsReserved: 1,
    seatNumbers: [3],
    pricePerSeat: 75,
    totalPrice: 75,
    tripOriginCity: 'Pirapemas - MA',
    tripDestinationCity: 'São Luís - MA',
    tripDepartureDate: '2026-12-12',
    tripDepartureTime: '08:00',
    tripDepartureTimestamp: Date.UTC(2026, 11, 12, 11, 0, 0, 0),
    tripDepartureLocation: 'Praça da Matriz',
    driverName: 'Carlos Eduardo',
    status: 'confirmed',
    createdAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
    ...overrides,
  };
}

function makeTicket(overrides: Partial<ScheduledTripTicket> = {}): ScheduledTripTicket {
  return {
    id: 'tkt_1',
    ticketNumber: 'PM-202612-0001-03',
    qrToken: 'tok_1',
    bookingId: 'bkg_1',
    tripId: 'sch_report_1',
    driverId: 'driver_1',
    driverName: 'Carlos Eduardo',
    passengerId: 'pax_1',
    passengerName: 'Ana Clara',
    vehicleType: 'van',
    originCity: 'Pirapemas - MA',
    destinationCity: 'São Luís - MA',
    departureDate: '2026-12-12',
    departureTime: '08:00',
    departureTimestamp: Date.UTC(2026, 11, 12, 11, 0, 0, 0),
    departureLocation: 'Praça da Matriz',
    pickupAddress: 'Rua Principal, 120 - Centro, Pirapemas - MA',
    boardingModality: 'door_to_door',
    seatNumber: 3,
    totalSeatsInBooking: 1,
    unitPrice: 75,
    totalBookingValue: 75,
    status: 'reserved',
    purchasedAt: '2026-12-11T10:00:00.000Z',
    createdAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
    ...overrides,
  };
}

describe('Scheduled Boarding List & Route Report', () => {
  it('groups passengers sharing normalized pickup addresses, preserves truthful addresses, and excludes cancelled bookings', () => {
    const trip = makeTrip();
    const bookings: ScheduledTripBooking[] = [
      makeBooking({
        id: 'bkg_1',
        passengerId: 'pax_1',
        passengerName: 'Ana Clara',
        pickupAddress: 'Rua Principal, 120 - Centro, Pirapemas - MA',
        seatNumbers: [3],
        seatsReserved: 1,
      }),
      makeBooking({
        id: 'bkg_2',
        passengerId: 'pax_2',
        passengerName: 'Bruno Mendes',
        pickupAddress: 'rua principal 120 centro pirapemas ma',
        pickupReference: undefined,
        dropoffLocation: undefined,
        seatNumbers: [4, 5],
        seatsReserved: 2,
      }),
      makeBooking({
        id: 'bkg_3',
        passengerId: 'pax_3',
        passengerName: 'Camila Costa',
        pickupAddress: 'Praça da Matriz, s/n',
        pickupReference: 'Ao lado da igreja',
        seatNumbers: [6],
        seatsReserved: 1,
      }),
      makeBooking({
        id: 'bkg_cancelled',
        passengerId: 'pax_4',
        passengerName: 'Passageiro Cancelado',
        pickupAddress: 'Rua Fictícia, 999',
        seatNumbers: [7],
        seatsReserved: 1,
        status: 'cancelled',
      }),
    ];

    const tickets: ScheduledTripTicket[] = [
      makeTicket({ id: 't1', bookingId: 'bkg_1', seatNumber: 3, status: 'validated' }),
      makeTicket({ id: 't2', bookingId: 'bkg_2', seatNumber: 4, status: 'reserved' }),
      makeTicket({ id: 't3', bookingId: 'bkg_2', seatNumber: 5, status: 'reserved' }),
      makeTicket({ id: 't4', bookingId: 'bkg_3', seatNumber: 6, status: 'validated' }),
      makeTicket({ id: 't5', bookingId: 'bkg_cancelled', seatNumber: 7, status: 'cancelled' }),
    ];

    const nowMs = Date.UTC(2026, 11, 12, 11, 15, 0, 0); // 08:15 America/Fortaleza
    const report = buildScheduledBoardingReport({ trip, bookings, tickets, nowMs });

    assert.equal(report.reportTitle, 'LISTA DE PASSAGEIROS E EMBARQUES');
    assert.equal(report.departureDateBR, '12/12/2026');
    assert.equal(report.generatedAtBR, '12/12/2026 às 08:15');
    assert.equal(report.vehicleTypeLabel, 'Van');
    assert.equal(report.vehiclePlate, 'PIR9F22');
    assert.equal(report.tripStatusLabel, 'EM ANDAMENTO');

    // Cancelled passenger MUST NOT appear in passengers or stops
    assert.equal(report.passengers.some((p) => p.passengerId === 'pax_4'), false);
    assert.equal(report.passengers.length, 3);
    assert.equal(report.stops.length, 2);

    // Stop 01 grouped Ana + Bruno faithfully without modifying their original text
    assert.equal(report.stops[0].passengerCount, 2);
    assert.equal(report.stops[0].seatCount, 3);
    assert.equal(report.stops[0].passengers[0].pickupAddress, 'Rua Principal, 120 - Centro, Pirapemas - MA');
    assert.equal(report.stops[0].passengers[1].pickupAddress, 'rua principal 120 centro pirapemas ma');
    assert.equal(report.stops[0].passengers[0].boardingStatusLabel, 'Embarcado (QR validado)');
    assert.equal(report.stops[0].passengers[1].boardingStatusLabel, 'Aguardando embarque');

    // Stop 02 has Camila without hallucinating a fake neighborhood
    assert.equal(report.stops[1].passengers[0].neighborhood, null);
    assert.equal(report.stops[1].passengers[0].boardingStatusLabel, 'Embarcado (QR validado)');

    // Summary counts
    assert.deepEqual(report.summary, {
      totalConfirmedPassengers: 3,
      totalReservedSeats: 4,
      boardedPassengersCount: 2,
      partiallyBoardedPassengersCount: 0,
      awaitingBoardingPassengersCount: 1,
      boardedSeatsCount: 2,
      awaitingBoardingSeatsCount: 2,
      distinctPickupStopsCount: 2,
      cancelledBookingsCount: 1,
      blockedSeatsCount: 2,
      availableRemainingSeats: 9,
    });

    const whatsappText = formatScheduledBoardingReportWhatsAppText(report);
    assert.match(whatsappText, /LISTA DE PASSAGEIROS E EMBARQUES/);
    assert.match(whatsappText, /Ana Clara/);
    assert.doesNotMatch(whatsappText, /Passageiro Cancelado/);
    assert.doesNotMatch(whatsappText, /rota otimizada/i);
  });

  it('extracts neighborhood only when truthfully identifiable and builds safe map URLs', () => {
    assert.equal(
      extractPickupNeighborhood('Rua Deputado Lister Caldas, 18A - Centro, Pirapemas - MA', 'Pirapemas - MA'),
      'Centro'
    );
    assert.equal(
      extractPickupNeighborhood('Av. Castelo Branco, Bairro São José, Pirapemas', 'Pirapemas - MA'),
      'São José'
    );
    assert.equal(
      extractPickupNeighborhood('Hospital Municipal', 'Pirapemas - MA'),
      null
    );

    const urls = buildPickupMapUrls('Praça da Matriz, 10', 'Pirapemas - MA');
    assert.match(urls.googleMapsUrl, /google\.com\/maps\/search\/\?api=1&query=/);
    assert.match(urls.wazeUrl, /waze\.com\/ul\?q=.*navigate=yes/);
  });
});
