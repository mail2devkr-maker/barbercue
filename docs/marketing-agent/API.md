# API

Base `/api/v1/admin/marketing-agent`. 404 until `MARKETING_AGENT_ENABLED=true`. The role is read from the
database on every request.

| Right     | Roles                         | May                                                                                   |
| --------- | ----------------------------- | ------------------------------------------------------------------------------------- |
| view      | Platform Viewer and all below | Read                                                                                  |
| manage    | Sales Admin and below         | Ideas, scripts, videos, approval, calendar, campaigns, comments, **stop everything**  |
| configure | Platform Admin, Co-founder    | Settings, mode, Brand Kit, adverts that cost money, lessons, start again after a stop |

| Route                                                                                              |                                                                          |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `GET me`, `GET overview`                                                                           | Rights, mode, today                                                      |
| `GET ideas`, `POST ideas/generate`, `POST ideas/:id`, `POST ideas/:id/write`                       | Idea lab. Actions: approve, reject (with reason), shortlist, alternative |
| `GET contents`, `GET contents/:id`, `PUT contents/:id`                                             | Videos. PUT saves a script as a new version                              |
| `GET contents/:id/versions/:n`, `/subtitles`, `/estimate?tier=`                                    | Old version, SRT, cost before making it                                  |
| `POST contents/:id/produce`                                                                        | `{ tier?, ratios?, scene? }`. `scene` makes one bought picture again     |
| `POST contents/:id/cancel`, `/decision`, `/archive`, `/variant`                                    | Variant: another language or city                                        |
| `GET calendar?from&to`, `GET platforms`, `POST posts`, `POST posts/:id`                            | Actions: cancel, retry, move, done, delete                               |
| `GET/POST campaigns`, `POST campaigns/:id`, `GET/POST ads`, `POST ads/:id`, `GET/POST experiments` | Growth                                                                   |
| `GET/PUT brand`, `PUT characters`, `PUT series`, `POST assets`, `POST assets/:key`                 | Brand kit. Asset upload: multipart `file` and `meta`                     |
| `GET/POST insights`, `POST research`, `GET learnings`, `POST learnings/run`, `POST learnings/:id`  | Market and lessons                                                       |
| `GET analytics`, `POST metrics`, `GET leads?days=`, `POST leads/collect`                           | Results. Unknown numbers are `null`                                      |
| `GET comments?status=`, `POST comments/:id`                                                        | Comments                                                                 |
| `GET/PUT settings`, `POST mode`, `POST stop`, `POST jobs/:id/retry`, `POST daily`                  | Control                                                                  |

Public:

| Route                                     |                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------- |
| `GET /api/v1/marketing/go/:code`          | Counts a click, answers where to go. The website's `/go/CODE` uses it |
| `GET /api/v1/marketing/stories`           | Films for the website page `/salon-stories`                           |
| `GET/POST /api/v1/marketing/meta/webhook` | Meta. The signature is required                                       |
