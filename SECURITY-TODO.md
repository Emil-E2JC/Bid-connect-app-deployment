# BidConnect Security TODO

## DB Module Authentication (htr_e0006_bidconnect_db)

**Status:** DB module currently runs with `auth.kind: "dummy"` in production.  
**Reason:** The physical destination `capm-bidconnectdb-api` in the subaccount uses "No Authentication" because IAS app-to-app trust is not yet configured.

### Steps to enable IAS on the DB module:

1. In `htr_e0006_bidconnect_db/package.json`, change auth kind from `"dummy"` to `"ias"`
2. In `htr_e0006_bidconnect_db/mta.yaml`, uncomment the auth binding:
   ```yaml
   - name: htr_e0006_bidconnect_db-auth
     parameters:
       config:
         credential-type: X509_GENERATED
   ```
3. Deploy the DB module — this creates the IAS application `htr-e0006-bidconnect-db`
4. In IAS Admin Console:
   - Find the app module's IAS application (`htr-e0006-bidconnect`)
   - Go to Application APIs > Dependencies
   - Add `bidconnect-db-api` dependency pointing to the DB module's IAS application
5. Update the `capm-bidconnectdb-api` destination in the BTP subaccount:

   | Property | Value |
   |----------|-------|
   | Name | `capm-bidconnectdb-api` |
   | Type | HTTP |
   | URL | `https://<htr_e0006_bidconnect_db-srv URL>` |
   | Proxy Type | Internet |
   | Authentication | `OAuth2UserTokenExchange` |
   | Token Service URL | `https://<ias-tenant>.accounts.ondemand.com/oauth2/token` |
   | Client ID | From app module's IAS service binding (`clientid`) |
   | Certificate / Secret | From app module's IAS service binding (X509 cert) |

   This tells the destination service to exchange the app module's token for one that the DB module accepts.

6. Verify end-to-end that the app module can still read/write through the DB module

### Risk while unprotected:

- The DB module's URL is not publicly exposed (no app router route)
- Only reachable via CF internal network through the destination
- Low risk in practice, but not defense-in-depth compliant

---

## CDS @requires Annotations (htr_e0006_bidconnect_app)

**Status:** All `@requires` annotations are commented out on every service.

### Steps to enable:

1. Verify AMS policies are deployed and assigned to test users in IAS
2. Uncomment `@requires` one service at a time (start with IntegrationService)
3. Test each service with a user who has the correct policy
4. Test each service with a user who does NOT have the policy (confirm 403)

### Services and their intended restrictions:

| Service | @requires | Consumers |
|---------|-----------|-----------|
| AdminService | Admin | Admin users via Admin UI |
| CandidateService | Candidate, Admin | Union employees via Candidate UI |
| LeaderService | Leader, Admin | Hiring leaders via Position Summary UI |
| CjbtService | CJBT, Admin | CJBT staff via Requisition Search UI |
| IntegrationService | IntegrationUser | CPI (M2M) |
| PriorityProcessingService | PriorityProcessor | Scheduler (M2M) |
| WorkflowService | WorkflowUser | SBPA (M2M) |

---

## Row-Level Security (CandidateService.Bids)

**Status:** `@restrict` annotation on Bids entity is commented out.

### Intended restriction:
```
@restrict: [
  { grant: ['READ', 'CREATE', 'UPDATE'], to: 'Candidate', where: 'employee.workEmail = $user' },
  { grant: ['*'], to: 'Admin' }
]
```

This ensures candidates can only see/modify their own bids. Enable after `@requires` is stable.

---

## M2M IAS Application Setup

For each external system calling BidConnect:

| System | IAS Dependency | Policy to assign |
|--------|---------------|-----------------|
| CPI | bidconnect-integration-api | cap.IntegrationUser |
| SBPA | bidconnect-workflow-api | cap.WorkflowUser |
| Scheduler | bidconnect-priority-api | cap.PriorityProcessor |

### Setup per system:
1. Register the external system as an IAS application (or use existing one)
2. In the external system's IAS app, go to Application APIs > Dependencies
3. Add the corresponding BidConnect provided API as a dependency
4. Assign the appropriate AMS policy to the external system's application
