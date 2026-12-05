# Manual review: PR #29, W1 run the itinerary auto-check on the pg-boss worker

Author: Navreet · Reviewer: Chahat

## Correctness

If the job runs twice, WHERE auto_check_status = 'Running' inside saveChecks makes the second run a clean no-op, and  mid-check restart rolls back the transaction so the worker can safely retry. but if a job completely exhausts its retries and fails, the itinerary gets stuck in Running forever with no UI recovery path.

## Security

Every SQL query uses $1, $2 parameters, and authorization stays intact on the route (requireUser and group rep checks still gate who can submit an itinerary to trigger a check).

## Performance

saveChecks runs an individual INSERT inside a for loop for each check result—even though there are only five rules, a single multi-row insert is cleaner, and we should make sure itineraries(id, auto_check_status) and auto_check_results(itinerary_id) are indexed.

## Naming

runItineraryCheck, registerItineraryCheckWorker, and saveChecks are clear and say exactly what they do, though itineraryController.js is starting to mix HTTP route handling with background worker setup.

## API design

POST /groups/:gid/itineraries still returns 201 Created, but auto_check_status is now 'Running' with an empty auto_checksarray when queued (versus 'Passed'/'Failed' when running inline), so the API contract/docs should note that clients need to poll.

## Documentation

The inline code comments were updated for W1, so double-check that the main README and .env.examplemention running worker.js alongside the web server for auto-checks to complete.
