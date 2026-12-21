# Writing statistics and sprint tests

Run `node --experimental-strip-types --test tests/stats.test.mjs` from the project root to check month boundaries, leap years, focus timing, data formats and privacy. Run `node tests/stats-browser.cjs` to test three isolated Chrome clients, a shared goal, deletions, writing after closing the panel and reload recovery. The browser test uses Playwright, esbuild and local Chrome. Set `CHROME_PATH` to override the browser path. The test uses synthetic activity and requires no production service.

## Manual checks

1. Open statistics from the speed indicator and adjust the daily target. Enter 20 characters and delete five. Verify that the daily, weekly and monthly totals each increase by 15. The hourly count sums the last hour of local minute buckets. Chapter goals remain separate.
2. Start a one-minute solo sprint and return to the manuscript. Check that writing after the deadline leaves the result unchanged. Closing the panel should keep you in the room.
3. On the same local network, open Ocera over HTTPS or localhost on each device. Have the host generate an invitation. The guest joins, pastes the invitation and returns the answer code. The host accepts each reply separately. Start when everyone is ready. The room holds up to eight participants.
4. Check that competitive results use net additions, shared goals sum each participant’s nonnegative progress and study rooms display focus time only. Gaps over a minute do not count toward focus time. A disconnected seat retains its last update. Reloading the host ends the room without archiving results.

## Data boundaries

Statistics cover all projects on the current device, including private ones, grouped by local calendar date. The statistics record stores net additions, edit counts, focus milliseconds, targets and recent minute totals. Concurrent tabs can overwrite the same minute bucket. Prefer one writing window. Clearing site data also clears the statistics.

Pairing uses WebRTC without STUN, TURN or relay servers. Exchange the temporary credentials and network candidates only with trusted participants. Connected clients share seat information, presence, timing, goals, net additions and focus progress. Study rooms always report zero characters. Network isolation, browser policies and background throttling can affect real devices.
