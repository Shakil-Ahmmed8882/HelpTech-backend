export const PostSearchableFields = ['title'];
import config from '../../config';

// Runtime price is configured in the backend environment and never accepted
// from the browser as the authoritative checkout amount.
export const PREMIUM_PRICE_BDT = Number.isFinite(config.premium_price_bdt)
  ? config.premium_price_bdt
  : 500;
