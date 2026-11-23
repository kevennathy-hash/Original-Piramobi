import assert from 'node:assert/strict';
import test from 'node:test';
import type { DriverCommissionRecord, Ride } from '../types/index.ts';
import {
  buildCommissionHistorySeries,
  buildCommissionLedgerCsv,
  buildCommissionRecordFromRide,
  buildDriverMonthlyStatementsFromRecords,
  buildEarningsChartSeries,
  calculateRideFinancialSplit,
  escapeCsvCell,
  filterCommissionRecordsByPeriod,
  getCommissionRecordId,
  getMonthlyStatementId,
  isRideEligibleForCommission,
  summarizeDriversForAdmin,
  summarizeDriverFinance,
} from './driverFinance.ts';

function makeSampleRide(overrides: Partial<Ride> = {}): Ride {
  return {
    id: 'ride_test_001',
    passengerId: 'pass_1',
    passengerName: 'Maria Clara',
    driverId: 'driver_1',
    driverName: 'Carlos Eduardo',
    vehicleType: 'car',
    origin: { address: 'Centro, Pirapemas - MA', lat: -3.7265, lng: -44.2225 },
    destination: { address: 'Cantanhede - MA', lat: -3.6333, lng: -44.3769 },
    distanceKm: 24,
    estimatedPrice: 100,
    finalPrice: 100,
    paymentMethod: 'pix',
    paymentStatus: 'paid',
    status: 'completed',
    declinedBy: [],
    createdAt: '2026-11-20T10:00:00.000Z',
    completedAt: '2026-11-20T10:35:00.000Z',
    ...overrides,
  };
}

function makeCommissionRecord(
  overrides: Partial<DriverCommissionRecord> = {}
): DriverCommissionRecord {
  return {
    id: 'comm_r1',
    rideId: 'r1',
    driverId: 'driver_1',
    driverName: 'Carlos Eduardo',
    passengerName: 'Passageiro Teste',
    originAddress: 'Centro',
    destinationAddress: 'Rodoviária',
    vehicleType: 'car',
    paymentMethod: 'pix',
    competenceMonth: '2026-11',
    rideCompletedAt: '2026-11-22T14:00:00.000Z',
    grossAmount: 20,
    commissionRate: 10,
    commissionAmount: 2,
    netAmount: 18,
    status: 'pending',
    createdAt: '2026-11-22T14:00:00.000Z',
    updatedAt: '2026-11-22T14:00:00.000Z',
    ...overrides,
  };
}

test('calculateRideFinancialSplit enforces exact 10% prompt example and cent conservation', () => {
  const rides = [20, 30, 15, 50];
  let totalGross = 0;
  let totalCommission = 0;
  let totalNet = 0;

  for (const val of rides) {
    const split = calculateRideFinancialSplit(val, 10);
    assert.equal(
      Number((split.commissionAmount + split.netAmount).toFixed(2)),
      split.grossAmount
    );
    totalGross += split.grossAmount;
    totalCommission += split.commissionAmount;
    totalNet += split.netAmount;
  }

  assert.equal(totalGross, 115);
  assert.equal(totalCommission, 11.5);
  assert.equal(totalNet, 103.5);

  const oddCentSplit = calculateRideFinancialSplit(33.33, 10);
  assert.equal(oddCentSplit.commissionAmount, 3.33);
  assert.equal(oddCentSplit.netAmount, 30);
  assert.equal(
    Number((oddCentSplit.commissionAmount + oddCentSplit.netAmount).toFixed(2)),
    oddCentSplit.grossAmount
  );
});

test('isRideEligibleForCommission only accepts completed rides with a driverId', () => {
  assert.equal(isRideEligibleForCommission({ status: 'completed', driverId: 'd1' }), true);
  assert.equal(isRideEligibleForCommission({ status: 'cancelled', driverId: 'd1' }), false);
  assert.equal(isRideEligibleForCommission({ status: 'expired', driverId: 'd1' }), false);
  assert.equal(isRideEligibleForCommission({ status: 'in_progress', driverId: 'd1' }), false);
  assert.equal(isRideEligibleForCommission({ status: 'accepted', driverId: 'd1' }), false);
  assert.equal(isRideEligibleForCommission({ status: 'completed', driverId: '' }), false);
});

test('buildCommissionRecordFromRide creates deterministic IDs and uses finalPrice when present', () => {
  const ride = makeSampleRide({ id: 'ride_abc_99', estimatedPrice: 90, finalPrice: 120 });
  const rec = buildCommissionRecordFromRide({
    ride,
    commissionRate: 10,
    nowIso: '2026-11-20T10:36:00.000Z',
  });

  assert.equal(rec.id, getCommissionRecordId('ride_abc_99'));
  assert.equal(rec.grossAmount, 120);
  assert.equal(rec.commissionAmount, 12);
  assert.equal(rec.netAmount, 108);
  assert.equal(rec.status, 'pending');
  assert.equal(rec.competenceMonth, '2026-11');
});

test('period filtering and summarizeDriverFinance compute today, 7d, thisMonth, and previousMonth accurately', () => {
  const now = new Date(2026, 10, 23, 14, 0, 0); // 2026-11-23 local time
  const todayIso = new Date(2026, 10, 23, 9, 30, 0).toISOString();
  const fourDaysAgoIso = new Date(2026, 10, 19, 16, 0, 0).toISOString();
  const earlierMonthIso = new Date(2026, 10, 2, 11, 0, 0).toISOString();
  const prevMonthIso = new Date(2026, 9, 15, 18, 0, 0).toISOString();

  const records: DriverCommissionRecord[] = [
    makeCommissionRecord({
      id: 'comm_1',
      rideId: 'r1',
      competenceMonth: '2026-11',
      rideCompletedAt: todayIso,
      grossAmount: 20,
      commissionAmount: 2,
      netAmount: 18,
      status: 'pending',
    }),
    makeCommissionRecord({
      id: 'comm_2',
      rideId: 'r2',
      competenceMonth: '2026-11',
      rideCompletedAt: fourDaysAgoIso,
      grossAmount: 30,
      commissionAmount: 3,
      netAmount: 27,
      status: 'awaiting_confirmation',
    }),
    makeCommissionRecord({
      id: 'comm_3',
      rideId: 'r3',
      competenceMonth: '2026-11',
      rideCompletedAt: earlierMonthIso,
      grossAmount: 50,
      commissionAmount: 5,
      netAmount: 45,
      status: 'paid',
    }),
    makeCommissionRecord({
      id: 'comm_4',
      rideId: 'r4',
      competenceMonth: '2026-10',
      rideCompletedAt: prevMonthIso,
      grossAmount: 100,
      commissionAmount: 10,
      netAmount: 90,
      status: 'paid',
    }),
  ];

  const summary = summarizeDriverFinance(records, now);
  assert.equal(summary.today.ridesCount, 1);
  assert.equal(summary.today.grossTotal, 20);
  assert.equal(summary.today.commissionTotal, 2);
  assert.equal(summary.today.netTotal, 18);

  assert.equal(summary.last7Days.ridesCount, 2);
  assert.equal(summary.last7Days.grossTotal, 50);
  assert.equal(summary.last7Days.commissionTotal, 5);

  assert.equal(summary.thisMonth.ridesCount, 3);
  assert.equal(summary.thisMonth.grossTotal, 100);
  assert.equal(summary.thisMonth.commissionTotal, 10);
  assert.equal(summary.thisMonth.pendingCommission, 2);
  assert.equal(summary.thisMonth.awaitingConfirmationCommission, 3);
  assert.equal(summary.thisMonth.paidCommission, 5);

  assert.equal(summary.previousMonth.ridesCount, 1);
  assert.equal(summary.previousMonth.grossTotal, 100);
  assert.equal(summary.previousMonth.paidCommission, 10);

  const customRange = filterCommissionRecordsByPeriod(
    records,
    'custom',
    '2026-11-18',
    '2026-11-23',
    now
  );
  assert.equal(customRange.length, 2);
});

test('buildEarningsChartSeries and buildCommissionHistorySeries produce complete chart series', () => {
  const now = new Date(2026, 10, 23, 14, 0, 0);
  const records: DriverCommissionRecord[] = [
    makeCommissionRecord({
      id: 'comm_t1',
      competenceMonth: '2026-11',
      rideCompletedAt: new Date(2026, 10, 23, 8, 15, 0).toISOString(),
      grossAmount: 100,
      commissionAmount: 10,
      netAmount: 90,
      status: 'pending',
    }),
    makeCommissionRecord({
      id: 'comm_p1',
      competenceMonth: '2026-10',
      rideCompletedAt: new Date(2026, 9, 10, 12, 0, 0).toISOString(),
      grossAmount: 200,
      commissionAmount: 20,
      netAmount: 180,
      status: 'paid',
    }),
  ];

  const todaySeries = buildEarningsChartSeries(records, 'today', undefined, undefined, now);
  assert.equal(todaySeries.length, 4);
  assert.equal(todaySeries.find((p) => p.key === '06')?.gross, 100);

  const sevenDaySeries = buildEarningsChartSeries(
    records,
    'last_7_days',
    undefined,
    undefined,
    now
  );
  assert.equal(sevenDaySeries.length, 7);

  const history = buildCommissionHistorySeries(records, [], now, 6);
  assert.equal(history.length, 6);
  const nov = history.find((h) => h.competenceMonth === '2026-11');
  const oct = history.find((h) => h.competenceMonth === '2026-10');
  assert.equal(nov?.pending, 10);
  assert.equal(nov?.closed, false);
  assert.equal(oct?.paid, 20);
  assert.equal(oct?.closed, true);
});

test('buildDriverMonthlyStatementsFromRecords automatically closes past months without marking pending as paid', () => {
  const now = new Date(2026, 10, 23, 14, 0, 0);
  const records: DriverCommissionRecord[] = [
    makeCommissionRecord({
      id: 'comm_oct_paid',
      rideId: 'r_oct_1',
      competenceMonth: '2026-10',
      rideCompletedAt: '2026-10-08T12:00:00.000Z',
      grossAmount: 300,
      commissionAmount: 30,
      netAmount: 270,
      status: 'paid',
    }),
    makeCommissionRecord({
      id: 'comm_oct_pending',
      rideId: 'r_oct_2',
      competenceMonth: '2026-10',
      rideCompletedAt: '2026-10-25T15:00:00.000Z',
      grossAmount: 150,
      commissionAmount: 15,
      netAmount: 135,
      status: 'pending',
    }),
    makeCommissionRecord({
      id: 'comm_nov_pending',
      rideId: 'r_nov_1',
      competenceMonth: '2026-11',
      rideCompletedAt: '2026-11-23T10:00:00.000Z',
      grossAmount: 100,
      commissionAmount: 10,
      netAmount: 90,
      status: 'pending',
    }),
  ];

  const statements = buildDriverMonthlyStatementsFromRecords({
    driverId: 'driver_1',
    driverName: 'Carlos Eduardo',
    records,
    now,
  });

  const octStmt = statements.find((s) => s.id === getMonthlyStatementId('driver_1', '2026-10'));
  const novStmt = statements.find((s) => s.id === getMonthlyStatementId('driver_1', '2026-11'));

  assert.ok(octStmt);
  assert.equal(octStmt.closed, true);
  assert.equal(octStmt.grossTotal, 450);
  assert.equal(octStmt.commissionTotal, 45);
  assert.equal(octStmt.paidCommissionTotal, 30);
  assert.equal(octStmt.pendingCommissionTotal, 15);
  assert.equal(octStmt.netTotal, 405);

  assert.ok(novStmt);
  assert.equal(novStmt.closed, false);
  assert.equal(novStmt.pendingCommissionTotal, 10);
});

test('summarizeDriversForAdmin aggregates drivers sorted by awaiting confirmation and pending debt', () => {
  const overview = summarizeDriversForAdmin({
    drivers: [
      { uid: 'd1', name: 'Carlos' },
      { uid: 'd2', name: 'Marcos' },
    ],
    records: [
      makeCommissionRecord({
        id: 'c1',
        driverId: 'd1',
        driverName: 'Carlos',
        grossAmount: 100,
        commissionAmount: 10,
        netAmount: 90,
        status: 'pending',
      }),
      makeCommissionRecord({
        id: 'c2',
        driverId: 'd2',
        driverName: 'Marcos',
        grossAmount: 300,
        commissionAmount: 30,
        netAmount: 270,
        status: 'awaiting_confirmation',
      }),
    ],
  });

  assert.equal(overview.totals.grossTotal, 400);
  assert.equal(overview.totals.commissionTotal, 40);
  assert.equal(overview.totals.driversAwaitingCount, 1);
  assert.equal(overview.totals.driversWithPendingCount, 1);
  assert.equal(overview.drivers[0].driverId, 'd2');
});

test('escapeCsvCell neutralizes formula injection and buildCommissionLedgerCsv formats PT-BR rows', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+1234'), `"'+1234"`);
  assert.equal(escapeCsvCell('-50'), `"-50"`.replace('"-', `"' -`.replace(' ', '')));
  assert.equal(escapeCsvCell('@SUM(A1)'), `"'@SUM(A1)"`);
  assert.equal(escapeCsvCell('Centro "Sul"'), `"Centro ""Sul"""`);

  const csv = buildCommissionLedgerCsv([
    makeCommissionRecord({
      passengerName: '=HYPERLINK("http://evil")',
      grossAmount: 100,
      commissionAmount: 10,
      netAmount: 90,
    }),
  ]);

  assert.match(csv, /^"ID Comissão";"ID Corrida"/);
  assert.match(csv, /"'=HYPERLINK/);
  assert.match(csv, /"100,00";"10%";"10,00";"90,00"/);
});
