import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyTask, reclassifyFromChangeSet, determineEvidenceRequirements,
  evaluateDeliveryEligibility, canRerunVerification
} from '../../40-脚本/lib/task-policy.mjs';

test('Intent 只做初步分类，真实 Auth ChangeSet 升级 Controlled', () => {
  const initial = classifyTask({ intent: '修改帮助文档', acceptance: '说明清楚' });
  assert.equal(initial.controlMode, 'quick');
  const upgraded = reclassifyFromChangeSet(initial, {
    files: [{ path: 'src/auth/permission.ts' }]
  });
  assert.equal(upgraded.controlMode, 'controlled');
});

test('UI 文件不自动要求 Browser', () => {
  const covers = determineEvidenceRequirements({
    classification: { controlMode: 'standard', structureImpact: 'local' },
    changeSet: { files: [{ path: 'src/page.vue' }] },
    acceptance: [],
    observableBrowserBehavior: false
  });
  assert.equal(covers.includes('browser'), false);
  assert.equal(covers.includes('typecheck'), true);
});

test('Review 只有显式要求时才是 Gate', () => {
  const common = {
    identityValid: true, scopeValid: true, userChangesIsolated: true,
    blockers: [], invalidEvidence: [], missingAcceptance: [], missingCovers: []
  };
  assert.equal(evaluateDeliveryEligibility(common).decision, 'waiting_acceptance');
  assert.equal(evaluateDeliveryEligibility({
    ...common,
    explicitReviewRequirement: { kind: 'independent-agent' },
    reviewSatisfied: false
  }).decision, 'reviewing');
});

test('相同输入失败禁止机械重跑，诊断性重试最多一次', () => {
  assert.equal(canRerunVerification({ previousFailure: true }).allowed, false);
  assert.equal(canRerunVerification({ previousFailure: true, diagnosticRetry: true, diagnosticRetryUsed: false }).allowed, true);
  assert.equal(canRerunVerification({ previousFailure: true, diagnosticRetry: true, diagnosticRetryUsed: true }).allowed, false);
});
