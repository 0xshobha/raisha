# Delivery estimate sample

This intentionally defective sample gives a release owner a small, reproducible
case to investigate. This contract applies only to `estimate.mjs`. The legacy
integration has no documented unit. Leave it alone until its owner confirms one.

- Function: `estimateMinutes(eta)`
- Parameter `eta`: Integer seconds.
- Return Value: Display whole minutes rounded up.
