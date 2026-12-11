# Steam catalog

The updater publishes `apps.json` (sorted unique App IDs for games and software) and
`metadata.json` (counts and update timestamps) in this directory. It keeps previously
seen App IDs, including any that Steam later delists.

Set the repository Actions secret `STEAM_API_KEY` and run **Update Steam catalog**
from the Actions tab to populate the first snapshot. The workflow also runs every two hours.
