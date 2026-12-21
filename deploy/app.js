// MyDevil Passenger entry point.
process.env.NODE_ENV = 'production';
import('./server-prod.mjs').catch((error) => {
  console.error(error);
  process.exit(1);
});
