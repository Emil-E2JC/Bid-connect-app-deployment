namespace htr.e0006.bidconnect.integration;

using { htr.e0006.bidconnect.service.BidConnectDataService as db } from './external/BidConnectExternalService';

/**
 * Integration Service — consumed by CPI (SAP Cloud Platform Integration).
 * CPI pushes Employee and Position master data into BidConnect.
 */
@path: '/odata/v4/integration'
//@requires: 'IntegrationUser'
service IntegrationService {

  entity Employees as projection on db.Employees;
  entity Positions as projection on db.Positions;
  entity JobLOPs   as projection on db.JobLOPs;
  entity Locations as projection on db.Locations;
  entity Headquarters as projection on db.Headquarters;

  annotate Employees with @Capabilities.DeleteRestrictions: { Deletable: false };
  annotate Positions with @Capabilities.DeleteRestrictions: { Deletable: false };
  annotate JobLOPs   with @Capabilities.DeleteRestrictions: { Deletable: false };
  annotate Locations with @Capabilities.DeleteRestrictions: { Deletable: false };
}
