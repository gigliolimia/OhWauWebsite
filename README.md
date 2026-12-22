# OH_WAU_PATITAS
 

## New client booking links (no deploy)
Make a Stripe Checkout Session in setup mode with metadata owp_booking=<name>-<6 random> and the booking JSON split into d0, d1, ... (max 450 characters each). It closes by itself after a day and can never charge anyone.
The link is ohwaupatitas.com/booking.html?b=<owp_booking>-<created in base 36>. Never put client phones or addresses in this repo or in the record.
