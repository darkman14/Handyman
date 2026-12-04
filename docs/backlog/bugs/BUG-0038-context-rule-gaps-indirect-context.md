---
id: BUG-0038
title: AC2 rule still misses a wrong context reached through IServiceScopeFactory, interface-typed helpers, helper IServiceProvider or a DbContext subclass
story: US-0016
criterion: AC2
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. Query handler takes `IServiceScopeFactory` (resolves AppDbContext at runtime), or a helper that takes `IServiceProvider`/`IServiceScopeFactory`, or an interface whose implementation takes AppDbContext, or a custom `DbContext` subclass.
2. Run `ArchitectureRules.ContextViolations`.

## Expected
Reported.

## Actual
0 violations. The rule only flags IServiceProvider / exact DbContext on the handler itself and does not follow interface-typed dependencies.

## Evidence
`BUGFIX_Bug0003_ContextRuleAttackTests.KNOWN_GAP_BUG_0038_context_reached_indirectly_is_not_reported` (5 cases, passing today; flip to expect >0). The direct, transitive-class, generic-wrapper, base-class, plain DbContext and IServiceProvider shapes are all caught, and legit shapes are not flagged.

## Suggested fix
Also flag IServiceScopeFactory and any type assignable to IServiceProvider or DbContext, apply the IServiceProvider check to followed helpers.

## Resolution
ArchitectureRules.ContextViolations now flags IServiceScopeFactory, any IServiceProvider-assignable type and any DbContext subclass other than AppDbContext/ReadDbContext, also in followed helpers, and follows interfaces to their implementations in the API and handler assemblies. Tests flipped.
