# BinG bug log

Format: case number, expected, actual.

## Test status

| Area | Status |
| --- | --- |
| Appendix D rows 1-13, parser only (Node, typed text) | Passed |
| Appendix D rows 1-18, desktop Chrome, typed input | Not yet run |
| Rows 1-5, 10, 11, 17, desktop Chrome, voice | Not yet run |
| Rows 1-5, 10, 11, 14, 16, 17, Android Chrome | Not yet run |
| Row 18, microphone blocked | Not yet run |
| No Kannada voice installed | Not yet run |

## Open bugs

None logged yet. Add entries below as testing finds them:

- Case #: expected ... / actual ...

## Fixed

- Row 13 and similar corrections replied "changed time" even when the time stayed the same. Now replies "changed bags" unless the time actually changed.
