'use strict';

/**
 * Snapshot Resolver
 *
 * Single entry point for deciding whether to read frozen snapshot data or live
 * data. Never hard-depends on a snapshot existing (full fallback):
 *
 *   - Posting Active                     → LIVE
 *   - Posting Closed + snapshot exists   → SNAPSHOT
 *   - Posting Closed + snapshot missing  → LIVE_FALLBACK (legacy/pending run)
 *
 * Two distinct concerns:
 *   - PostingPositionSnapshots  → the VACANT position being bid on (1 per posting)
 *   - EmployeeSnapshots         → each bidder's OWN employment state (1 per bid)
 */

function isClosed(posting) {
  return Boolean(posting && posting.status === 'Closed');
}

// ─── Position (vacant role being bid on) ──────────────────────────────────────

/**
 * Resolves the vacant position for a posting.
 * @returns {{ source: 'SNAPSHOT'|'LIVE'|'LIVE_FALLBACK', position: object, postingContext: object, snapshot: object|null }}
 */
async function resolvePositionData(db, posting) {
  const { PostingPositionSnapshots, Positions, Requisitions, PostingRequisitions } = db.entities;

  if (isClosed(posting) && PostingPositionSnapshots) {
    const rows = await db.read(PostingPositionSnapshots)
      .where({ posting_ID: posting.ID })
      .orderBy('snapshotAt desc')
      .limit(1);
    const snapshot = rows && rows[0];
    if (snapshot) {
      return {
        source: 'SNAPSHOT',
        position: mapPositionSnapshot(snapshot),
        postingContext: mapPostingContext(snapshot),
        snapshot
      };
    }
  }

  // Fallback: resolve the live vacant position via the primary requisition (1:1).
  let positionId = null;
  if (PostingRequisitions && posting && posting.ID) {
    const link = await db.read(PostingRequisitions)
      .where({ posting_ID: posting.ID, isPrimary: true, isDeleted: false })
      .limit(1);
    const requisitionId = link && link[0] && link[0].requisition_ID;
    if (requisitionId && Requisitions) {
      const reqRows = await db.read(Requisitions)
        .where({ ID: requisitionId, isDeleted: false })
        .limit(1);
      positionId = reqRows && reqRows[0] && reqRows[0].primaryPosition_positionId;
    }
  }

  const position = positionId && Positions
    ? (await db.read(Positions).where({ positionId, isDeleted: false }).limit(1))[0]
    : null;

  return {
    // If closed but no snapshot, this is a fallback (legacy run / capture pending).
    source: isClosed(posting) ? 'LIVE_FALLBACK' : 'LIVE',
    position: position || {},
    postingContext: posting || {},
    snapshot: null
  };
}

// ─── Employee (bidder's own state) ────────────────────────────────────────────

/**
 * Resolves the bidder's employee data for a given bid.
 * @returns {{ source: 'SNAPSHOT'|'LIVE'|'LIVE_FALLBACK', employee: object, snapshot: object|null }}
 */
async function resolveEmployeeData(db, bid, posting) {
  const { EmployeeSnapshots, Employees } = db.entities;

  if (isClosed(posting) && EmployeeSnapshots && bid && bid.ID) {
    const rows = await db.read(EmployeeSnapshots)
      .where({ bid_ID: bid.ID, posting_ID: posting.ID })
      .orderBy('snapshotAt desc')
      .limit(1);
    const snapshot = rows && rows[0];
    if (snapshot) {
      return { source: 'SNAPSHOT', employee: mapSnapshotToEmployee(snapshot), snapshot };
    }
  }

  const employee = bid && bid.employee_employeeId && Employees
    ? (await db.read(Employees).where({ employeeId: bid.employee_employeeId, isDeleted: false }).limit(1))[0]
    : null;

  return {
    source: isClosed(posting) ? 'LIVE_FALLBACK' : 'LIVE',
    employee: employee || {},
    snapshot: null
  };
}

// ─── Mappers ──────────────────────────────────────────────────────────────────

/** PostingPositionSnapshots → Position-like object for UI/report consumption. */
function mapPositionSnapshot(s) {
  return {
    positionId: s.positionId,
    positionTitle: s.positionTitle,
    postingDescription: s.postingDescription,
    desiredQualifications: s.desiredQualifications,
    status: s.positionStatus,
    effectiveStartDate: s.effectiveStartDate,
    targetFillDate: s.targetFillDate,
    jobCode_code: s.jobCode,
    jobCodeDescription: s.jobCodeDescription,
    jobLevel_code: s.jobLevel,
    jobFamily: s.jobFamily,
    jobSubFamily: s.jobSubFamily,
    payScaleArea: s.payScaleArea,
    payScaleType: s.payScaleType,
    payScaleGroup: s.payScaleGroup,
    payScaleLevel: s.payScaleLevel,
    hourlyRateMin: s.hourlyRateMin,
    hourlyRateMax: s.hourlyRateMax,
    company: s.company,
    businessUnit: s.businessUnit,
    division: s.division,
    department: s.department,
    costCenter: s.costCenter,
    region: s.region,
    location_code: s.locationCode,
    locationDescription: s.locationDescription,
    headquarter_code: s.headquarterCode,
    headquarterDescription: s.headquarterDescription,
    promoDemoArea: s.promoDemoArea,
    union_code: s.unionCode,
    unionDescription: s.unionDescription,
    workSchedule: s.workSchedule,
    regularTemporary: s.regularTemporary,
    fullTimePartTime: s.fullTimePartTime,
    employmentType: s.employmentType,
    employeeClass: s.employeeClass,
    gasPoolDrugTest: s.gasPoolDrugTest,
    frClothing: s.frClothing,
    fieldFacing: s.fieldFacing,
    transmissionLine: s.transmissionLine,
    classALicense: s.classALicense,
    nerc: s.nerc,
    faa: s.faa,
    careerStage: s.careerStage,
    manager_employeeId: s.managerEmployeeId,
    managerName: s.managerName,
    incumbent_employeeId: s.incumbentEmployeeId,
    incumbentName: s.incumbentName,
    _snapshotAt: s.snapshotAt,
    _snapshotSource: 'PostingPositionSnapshots'
  };
}

/** Posting-level context frozen inside the position snapshot. */
function mapPostingContext(s) {
  return {
    postingId: s.postingId,
    beginDate: s.postingBeginDate,
    endDate: s.postingEndDate,
    postingOpenDateTime: s.postingOpenDateTime,
    postingCloseDateTime: s.postingCloseDateTime,
    jobCode_code: s.postingJobCode,
    laborAgreementDept: s.postingLaborAgreementDept,
    qualificationsSummary: s.postingQualificationsSummary,
    priorityScenario: s.priorityScenario
  };
}

/** EmployeeSnapshots → Employee-like object for UI/report consumption. */
function mapSnapshotToEmployee(s) {
  return {
    employeeId: s.employeeId,
    lanId: s.lanId,
    legalFirstName: s.legalFirstName,
    legalLastName: s.legalLastName,
    preferredName: s.preferredName,
    workEmail: s.workEmail,
    personalEmail: s.personalEmail,
    employeeStatus: s.employeeStatus,
    employeeEventReason: s.employeeEventReason,
    employmentType: s.employmentType,
    employeeClass: s.employeeClass,
    company: s.company,
    businessUnit: s.businessUnit,
    division: s.division,
    department: s.department,
    costCenter: s.costCenter,
    supervisor_employeeId: s.supervisorEmployeeId,
    location_code: s.locationCode,
    headquarter_code: s.headquarterCode,
    currentPosition_positionId: s.currentPositionId,
    currentJobCode_code: s.currentJobCode,
    laborAgreementDept: s.laborAgreementDept,
    personnelArea: s.personnelArea,
    personnelSubArea: s.personnelSubArea,
    payScaleArea: s.payScaleArea,
    payScaleType: s.payScaleType,
    payScaleGroup: s.payScaleGroup,
    payScaleLevel: s.payScaleLevel,
    currentShift: s.currentShift,
    currentWorkSchedule: s.currentWorkSchedule,
    standardWeeklyHours: s.standardWeeklyHours,
    hireDate: s.hireDate,
    originalHireDate: s.originalHireDate,
    adjustedServiceDate: s.adjustedServiceDate,
    escGoldCircle: s.escGoldCircle,
    careerStage: s.careerStage,
    probationStatus: s.probationStatus,
    disciplinaryRestrictionFlag: s.disciplinaryRestrictionFlag,
    disciplinaryRestrictionDate: s.disciplinaryRestrictionDate,
    recallLayoffStatus: s.recallLayoffStatus,
    rehireEligibility: s.rehireEligibility,
    qualificationProfileId: s.qualificationProfileId,
    requiredCertificationFlags: s.requiredCertificationFlags,
    licenseExpirationDates: s.licenseExpirationDates,
    medicalFitnessClearanceFlag: s.medicalFitnessClearanceFlag,
    previousBidAwardDate: s.previousBidAwardDate,
    topOfRateIndicator: s.topOfRateIndicator,
    topOfRateDate: s.topOfRateDate,
    tieBreakCode: s.tieBreakCode,
    union_code: s.unionCode,
    bidUnit_code: s.bidUnitCode,
    aRights: s.aRights,
    _snapshotAt: s.snapshotAt,
    _snapshotSource: 'EmployeeSnapshots'
  };
}

module.exports = {
  resolvePositionData,
  resolveEmployeeData,
  mapPositionSnapshot,
  mapPostingContext,
  mapSnapshotToEmployee
};
