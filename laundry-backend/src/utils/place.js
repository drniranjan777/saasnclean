const { REGIONS } = require('../config/store-country');

/**
 * Places. India: a 6-digit pincode, its city and state. A country with regions (the UAE) has no pincodes: the area's
 * name is kept in their place and the emirate as the city, so an order still finds the store that serves it.
 */
const PLACE = REGIONS ? { one: 'area', One: 'Area', many: 'areas' } : { one: 'pincode', One: 'Pincode', many: 'pincodes' };
const AREA_MAX = 60;

/** What is wrong with an area's name or its emirate; null when both are right */
const areaProblem = (area, region) => {
  if (area.length < 2 || area.length > AREA_MAX) return 'Enter the name of the area';
  return REGIONS.includes(region) ? null : `Choose the emirate: ${REGIONS.join(', ')}`;
};

/** 'House 4, Bengaluru, Karnataka, 560034' or 'Villa 12, Al Barsha, Dubai' */
const placeText = ({ addressLine, city, state, pincode }) => (REGIONS
  ? [addressLine, pincode, city, state !== city && state]
  : [addressLine, city, state, pincode]).filter(Boolean).join(', ');

/** The state, for the place of supply; the emirate is kept as the city */
const stateOf = (place) => place?.state || (REGIONS && place?.city) || '';

module.exports = { REGIONS, PLACE, areaProblem, placeText, stateOf };
