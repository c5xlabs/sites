// The commit a build is made from, for the `release` tag: `RELEASE` in the environment, or "development".
export const release = () => process.env.RELEASE?.trim() || 'development';
