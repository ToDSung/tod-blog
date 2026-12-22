/* eslint-disable */
const baseConfig = require('../../jest.config.base.js');

module.exports = {
  ...baseConfig,
  displayName: 'leetcode',
  coverageDirectory: '../../coverage/packages/leetcode',
  passWithNoTests: false,
};
