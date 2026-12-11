# Steam catalog

The updater publishes separate lists of sorted, unique Steam App IDs in
`games.json` and `software.json`. The `metadata.json` file reports separate
counts, update timestamps, and run statistics. Each list retains previously seen
App IDs, including items that Steam later delists.

Set the repository Actions secret `STEAM_API_KEY` and run **Update Steam catalog**
from the Actions tab to populate the first snapshot. The workflow also runs every two hours.
