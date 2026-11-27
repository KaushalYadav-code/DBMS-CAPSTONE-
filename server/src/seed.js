import "dotenv/config";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MongoClient, ObjectId } from "mongodb";

const SEED_NAMESPACE = "depgraph-bulk-v1";
const RECORDS_PER_COLLECTION = 100;
const DIRECT_DEPENDENCY_COUNT = 85;
const TRANSITIVE_DEPENDENCY_COUNT = RECORDS_PER_COLLECTION - DIRECT_DEPENDENCY_COUNT;
const GRAPH_FEATURED_PROJECT_START_INDEX = 90;
const GRAPH_FEATURED_PROJECT_COUNT = 10;
const GRAPH_PACKAGES_PER_PROJECT = 6;
const GRAPH_DEPENDENCIES_PER_PROJECT = 8;
const LOCAL_MONGODB_URI = "mongodb://127.0.0.1:27017";
const COLLECTIONS = ["projects", "packages", "dependencies", "vulnerabilities"];
const IDENTITY_FIELDS = {
  projects: ["nameKey"],
  packages: ["name", "version", "ecosystem"],
  dependencies: ["projectId", "sourcePackageId", "targetPackageId"],
  vulnerabilities: ["identifier"]
};

const projectArchetypes = [
  {
    name: "React Customer Portal",
    ecosystem: "npm",
    owner: "Web Experience",
    description: "Synthetic React portal with a Node.js and Express API for account and support workflows."
  },
  {
    name: "Express Billing API",
    ecosystem: "npm",
    owner: "Payments Platform",
    description: "Synthetic Node.js and Express service for billing, invoices, and payment orchestration."
  },
  {
    name: "Flask Analytics Service",
    ecosystem: "PyPI",
    owner: "Data Platform",
    description: "Synthetic Python and Flask API for reporting, event aggregation, and analytics."
  },
  {
    name: "Python Identity Worker",
    ecosystem: "PyPI",
    owner: "Identity Systems",
    description: "Synthetic Python worker for identity synchronization and scheduled account maintenance."
  },
  {
    name: "Maven Integration Service",
    ecosystem: "Maven",
    owner: "Integration Engineering",
    description: "Synthetic Java and Maven service for internal integrations and message processing."
  }
];

const packageRoles = {
  npm: ["api-client", "react-widgets", "express-middleware", "request-cache", "config-loader"],
  PyPI: ["flask-extension", "python-client", "data-utils", "schema-tools", "task-runner"],
  Maven: ["http-client", "metrics-adapter", "logging-core", "json-mapper", "build-helper"]
};

const licenses = ["MIT", "Apache-2.0", "BSD-3-Clause", "ISC", "MPL-2.0"];
const severities = ["Critical", "High", "Medium", "Low"];
const findingStatuses = ["Open", "Resolved", "Accepted"];

function seededObjectId(kind, number) {
  const digest = createHash("sha256")
    .update(`${SEED_NAMESPACE}:${kind}:${String(number).padStart(3, "0")}`)
    .digest("hex")
    .slice(0, 24);
  return new ObjectId(digest);
}

function projectDocuments(now) {
  return Array.from({ length: RECORDS_PER_COLLECTION }, (_, index) => {
    const archetype = projectArchetypes[index % projectArchetypes.length];
    const suffix = String(index + 1).padStart(3, "0");
    const name = `${archetype.name} Demo ${suffix}`;
    return {
      _id: seededObjectId("project", index + 1),
      name,
      nameKey: name.toLocaleLowerCase("en-US"),
      description: `${archetype.description} Synthetic DepGraph bulk-seed record ${suffix}; not a production project.`,
      owner: archetype.owner,
      ecosystem: archetype.ecosystem,
      repository: "",
      createdAt: now,
      updatedAt: now
    };
  });
}

function normalizedEcosystem(value, fallbackIndex = 0) {
  const ecosystem = String(value || "").trim().toLowerCase();
  if (ecosystem.includes("pypi") || ecosystem.includes("python") || ecosystem.includes("flask")) return "PyPI";
  if (ecosystem.includes("maven") || ecosystem.includes("java")) return "Maven";
  if (ecosystem.includes("npm") || ecosystem.includes("node") || ecosystem.includes("react") || ecosystem.includes("express")) return "npm";
  return ["npm", "PyPI", "Maven"][fallbackIndex % 3];
}

function packageName(ecosystem, index) {
  const suffix = String(index + 1).padStart(3, "0");
  const role = packageRoles[ecosystem][index % packageRoles[ecosystem].length];
  if (ecosystem === "Maven") return `org.depgraph.demo:${role}-${suffix}`;
  if (ecosystem === "npm") return `@depgraph-demo/${role}-${suffix}`;
  return `depgraph-demo-${role}-${suffix}`;
}

function packageDocument(index, ecosystem, now) {
  const minor = Math.floor(index / 10);
  const patch = index % 10;
  const version = `1.${minor}.${patch}`;
  const role = packageRoles[ecosystem][index % packageRoles[ecosystem].length];
  return {
    _id: seededObjectId("package", index + 1),
    name: packageName(ecosystem, index),
    version,
    comparisonVersion: `1.${minor + 1}.0`,
    ecosystem,
    license: licenses[index % licenses.length],
    description: `Synthetic ${ecosystem} ${role} package for the DepGraph local demonstration dataset.`,
    createdAt: now,
    updatedAt: now
  };
}

function graphPackageName(project, projectNumber, role) {
  const ecosystem = normalizedEcosystem(project.ecosystem);
  const suffix = String(projectNumber).padStart(3, "0");
  const graphName = `graph-${suffix}-${role}`;
  if (ecosystem === "Maven") return `org.depgraph.demo:${graphName}`;
  if (ecosystem === "npm") return `@depgraph-demo/${graphName}`;
  return `depgraph-demo-${graphName}`;
}

function buildGraphEnrichment(projects, now) {
  const roles = ["core", "http", "config", "parser", "adapter", "utils"];
  const relationshipShape = [
    { source: null, target: 0 },
    { source: null, target: 1 },
    { source: null, target: 2 },
    { source: 0, target: 3 },
    { source: 0, target: 4 },
    { source: 1, target: 5 },
    { source: 3, target: 5 },
    { source: 2, target: 4 }
  ];
  const featuredProjects = projects.slice(
    GRAPH_FEATURED_PROJECT_START_INDEX,
    GRAPH_FEATURED_PROJECT_START_INDEX + GRAPH_FEATURED_PROJECT_COUNT
  );
  if (featuredProjects.length !== GRAPH_FEATURED_PROJECT_COUNT) {
    throw new Error("The deterministic graph enrichment requires 100 seeded demo projects.");
  }

  const graphPackages = [];
  const graphDependencies = [];
  for (const [projectOffset, project] of featuredProjects.entries()) {
    const projectNumber = GRAPH_FEATURED_PROJECT_START_INDEX + projectOffset + 1;
    const projectPackages = roles.map((role, packageOffset) => ({
      _id: seededObjectId("graph-package", (projectNumber - 1) * GRAPH_PACKAGES_PER_PROJECT + packageOffset + 1),
      name: graphPackageName(project, projectNumber, role),
      version: "1.0.0",
      comparisonVersion: "1.1.0",
      ecosystem: normalizedEcosystem(project.ecosystem),
      license: licenses[(projectNumber + packageOffset) % licenses.length],
      description: `Synthetic ${normalizedEcosystem(project.ecosystem)} graph package for ${project.name}; local demonstration data.`,
      createdAt: now,
      updatedAt: now
    }));
    graphPackages.push(...projectPackages);

    for (const [edgeOffset, relationship] of relationshipShape.entries()) {
      const target = projectPackages[relationship.target];
      graphDependencies.push({
        _id: seededObjectId("graph-dependency", (projectNumber - 1) * GRAPH_DEPENDENCIES_PER_PROJECT + edgeOffset + 1),
        projectId: project._id,
        sourcePackageId: relationship.source === null ? null : projectPackages[relationship.source]._id,
        targetPackageId: target._id,
        dependencyType: relationship.source === null ? "direct" : "transitive",
        versionConstraint: "^1.0.0",
        reviewStatus: "current",
        createdAt: now,
        updatedAt: now
      });
    }
  }

  return { featuredProjects, graphPackages, graphDependencies };
}

function normalizeIdentityValue(value) {
  if (value instanceof ObjectId) return value.toHexString();
  if (value === undefined || value === null) return null;
  return String(value);
}

function identityKey(record, fields) {
  return JSON.stringify(fields.map((field) => normalizeIdentityValue(record[field])));
}

function valuesMatch(left, right) {
  if (left instanceof ObjectId && right instanceof ObjectId) return left.equals(right);
  return left === right;
}

function duplicateIdentityGroups(records, fields) {
  const counts = new Map();
  for (const record of records) {
    const key = identityKey(record, fields);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.values()].filter((count) => count > 1).length;
}

function buildPackageAndRelationshipDocuments({
  baseProjects,
  basePackages,
  baseDependencies,
  projects,
  now
}) {
  const directProjects = [
    ...baseProjects.slice(0, Math.min(baseProjects.length, 5)),
    ...projects.slice(0, DIRECT_DEPENDENCY_COUNT - Math.min(baseProjects.length, 5))
  ];
  const directSpecs = directProjects.map((project, index) => ({
    projectId: project._id,
    packageIndex: index,
    ecosystem: normalizedEcosystem(project.ecosystem, index)
  }));

  const baseProjectIds = new Set(baseProjects.map((project) => project._id.toHexString()));
  const basePackageMap = new Map(basePackages.map((pkg) => [pkg._id.toHexString(), pkg]));
  const existingSources = baseDependencies
    .filter((dependency) =>
      !dependency.sourcePackageId &&
      baseProjectIds.has(dependency.projectId?.toHexString?.() || "") &&
      basePackageMap.has(dependency.targetPackageId?.toHexString?.() || ""))
    .map((dependency) => {
      const pkg = basePackageMap.get(dependency.targetPackageId.toHexString());
      const project = baseProjects.find((item) => item._id.equals(dependency.projectId));
      return {
        projectId: dependency.projectId,
        sourcePackageId: dependency.targetPackageId,
        ecosystem: normalizedEcosystem(pkg?.ecosystem || project?.ecosystem)
      };
    });

  const fallbackSources = directSpecs.map((spec) => ({
    projectId: spec.projectId,
    sourcePackageId: seededObjectId("package", spec.packageIndex + 1),
    ecosystem: spec.ecosystem
  }));
  const transitiveSources = [
    ...existingSources.slice(0, TRANSITIVE_DEPENDENCY_COUNT),
    ...fallbackSources.slice(0, Math.max(0, TRANSITIVE_DEPENDENCY_COUNT - existingSources.length))
  ].slice(0, TRANSITIVE_DEPENDENCY_COUNT);

  const packageEcosystems = [
    ...directSpecs.map((spec) => spec.ecosystem),
    ...transitiveSources.map((source) => source.ecosystem)
  ];
  if (packageEcosystems.length !== RECORDS_PER_COLLECTION) {
    throw new Error("Unable to construct exactly 100 package ecosystems for the seed batch.");
  }

  const packages = packageEcosystems.map((ecosystem, index) => packageDocument(index, ecosystem, now));
  const dependencies = [
    ...directSpecs.map((spec, index) => {
      const pkg = packages[spec.packageIndex];
      const minor = Math.floor(spec.packageIndex / 10);
      return {
        _id: seededObjectId("dependency", index + 1),
        projectId: spec.projectId,
        sourcePackageId: null,
        targetPackageId: pkg._id,
        dependencyType: "direct",
        versionConstraint: `^${pkg.version.split(".")[0]}.${minor}.0`,
        reviewStatus: index % 10 === 0 ? "review" : "current",
        createdAt: now,
        updatedAt: now
      };
    }),
    ...transitiveSources.map((source, index) => {
      const packageIndex = DIRECT_DEPENDENCY_COUNT + index;
      const pkg = packages[packageIndex];
      const minor = Math.floor(packageIndex / 10);
      return {
        _id: seededObjectId("dependency", DIRECT_DEPENDENCY_COUNT + index + 1),
        projectId: source.projectId,
        sourcePackageId: source.sourcePackageId,
        targetPackageId: pkg._id,
        dependencyType: "transitive",
        versionConstraint: `^${pkg.version.split(".")[0]}.${minor}.0`,
        reviewStatus: index % 7 === 0 ? "review" : "current",
        createdAt: now,
        updatedAt: now
      };
    })
  ];

  return { packages, dependencies };
}

function vulnerabilityDocuments(packages, now) {
  return packages.map((pkg, index) => {
    const minor = Math.floor(index / 10);
    const suffix = String(index + 1).padStart(3, "0");
    return {
      _id: seededObjectId("vulnerability", index + 1),
      packageId: pkg._id,
      identifier: `DG-DEMO-BULK-${suffix}`,
      severity: severities[index % severities.length],
      description: `Synthetic demonstration finding ${suffix}. This is not a verified advisory, CVE, or scan result.`,
      affectedVersions: `^1.${minor}.0`,
      recommendedAction: "Demonstration note only. Check a trusted advisory source and upstream release notes before taking action.",
      status: findingStatuses[index % findingStatuses.length],
      verificationStatus: "sample",
      sourceUrl: "",
      createdAt: now,
      updatedAt: now
    };
  });
}

async function buildSeedPlan(db) {
  const now = new Date();
  const projects = projectDocuments(now);
  const seededProjectIds = projects.map((project) => project._id);
  const seededPackageIds = Array.from({ length: RECORDS_PER_COLLECTION }, (_, index) => seededObjectId("package", index + 1));
  const seededDependencyIds = Array.from({ length: RECORDS_PER_COLLECTION }, (_, index) => seededObjectId("dependency", index + 1));

  const [baseProjects, basePackages, baseDependencies] = await Promise.all([
    db.collection("projects").find({ _id: { $nin: seededProjectIds } }).sort({ name: 1, _id: 1 }).toArray(),
    db.collection("packages").find({ _id: { $nin: seededPackageIds } }).sort({ name: 1, version: 1, _id: 1 }).toArray(),
    db.collection("dependencies").find({ _id: { $nin: seededDependencyIds }, sourcePackageId: null }).sort({ projectId: 1, targetPackageId: 1, _id: 1 }).toArray()
  ]);

  const { packages, dependencies } = buildPackageAndRelationshipDocuments({
    baseProjects,
    basePackages,
    baseDependencies,
    projects,
    now
  });
  const vulnerabilities = vulnerabilityDocuments(packages, now);
  const graphEnrichment = buildGraphEnrichment(projects, now);

  return { projects, packages, dependencies, vulnerabilities, ...graphEnrichment };
}

function naturalFilter(record, fields) {
  return Object.fromEntries(fields.map((field) => [field, record[field] ?? null]));
}

async function preflightCollection(db, collectionName, records) {
  const fields = IDENTITY_FIELDS[collectionName];
  if (duplicateIdentityGroups(records, fields)) {
    throw new Error(`Generated ${collectionName} batch contains duplicate natural identities.`);
  }

  const collection = db.collection(collectionName);
  const ids = records.map((record) => record._id);
  const idMatches = await collection.find({ _id: { $in: ids } }).toArray();
  const expectedById = new Map(records.map((record) => [record._id.toHexString(), record]));
  for (const existing of idMatches) {
    const expected = expectedById.get(existing._id.toHexString());
    if (!fields.every((field) => valuesMatch(existing[field], expected[field]))) {
      throw new Error(`A deterministic seed ID in ${collectionName} is already used by a different record; no writes were started.`);
    }
  }

  const expectedByNaturalKey = new Map(records.map((record) => [identityKey(record, fields), record]));
  const projection = Object.fromEntries(["_id", ...fields].map((field) => [field, 1]));
  const naturalMatches = await collection
    .find({ $or: records.map((record) => naturalFilter(record, fields)) }, { projection })
    .toArray();
  for (const existing of naturalMatches) {
    const expected = expectedByNaturalKey.get(identityKey(existing, fields));
    if (!expected || !existing._id.equals(expected._id)) {
      throw new Error(`A natural-key collision was found in ${collectionName}; existing records were left untouched and no writes were started.`);
    }
  }
}

async function preflightSeedPlan(db, plan) {
  if (duplicateIdentityGroups([...plan.packages, ...plan.graphPackages], IDENTITY_FIELDS.packages)) {
    throw new Error("Generated package batches contain duplicate natural identities.");
  }
  if (duplicateIdentityGroups([...plan.dependencies, ...plan.graphDependencies], IDENTITY_FIELDS.dependencies)) {
    throw new Error("Generated dependency batches contain duplicate natural identities.");
  }
  for (const collectionName of COLLECTIONS) {
    await preflightCollection(db, collectionName, plan[collectionName]);
  }
  await preflightCollection(db, "packages", plan.graphPackages);
  await preflightCollection(db, "dependencies", plan.graphDependencies);
}

async function collectionCounts(db) {
  return Object.fromEntries(await Promise.all(COLLECTIONS.map(async (name) => [
    name,
    await db.collection(name).countDocuments()
  ])));
}

async function seededRecordCounts(db, plan) {
  return Object.fromEntries(await Promise.all(COLLECTIONS.map(async (name) => [
    name,
    await db.collection(name).countDocuments({ _id: { $in: plan[name].map((record) => record._id) } })
  ])));
}

async function graphRecordCounts(db, plan) {
  const [packages, dependencies] = await Promise.all([
    db.collection("packages").countDocuments({ _id: { $in: plan.graphPackages.map((record) => record._id) } }),
    db.collection("dependencies").countDocuments({ _id: { $in: plan.graphDependencies.map((record) => record._id) } })
  ]);
  return { packages, dependencies };
}

async function upsertSeedBatch(db, collectionName, records) {
  const operations = records.map((record) => ({
    updateOne: {
      filter: { _id: record._id },
      update: { $setOnInsert: record },
      upsert: true
    }
  }));
  const result = await db.collection(collectionName).bulkWrite(operations, { ordered: true });
  return result.upsertedCount;
}

async function duplicateKeyGroups(collection, match, groupKey) {
  const rows = await collection.aggregate([
    { $match: match },
    { $group: { _id: groupKey, documents: { $sum: 1 } } },
    { $match: { documents: { $gt: 1 } } },
    { $count: "groups" }
  ]).toArray();
  return rows[0]?.groups || 0;
}

async function databaseDuplicateSummary(db) {
  const [projects, packages, dependencies, vulnerabilities] = await Promise.all([
    duplicateKeyGroups(db.collection("projects"), { nameKey: { $type: "string" } }, "$nameKey"),
    duplicateKeyGroups(
      db.collection("packages"),
      { name: { $type: "string" }, version: { $type: "string" }, ecosystem: { $type: "string" } },
      { name: "$name", version: "$version", ecosystem: "$ecosystem" }
    ),
    duplicateKeyGroups(
      db.collection("dependencies"),
      { projectId: { $type: "objectId" }, targetPackageId: { $type: "objectId" } },
      {
        projectId: "$projectId",
        sourcePackageId: { $ifNull: ["$sourcePackageId", null] },
        targetPackageId: "$targetPackageId"
      }
    ),
    duplicateKeyGroups(db.collection("vulnerabilities"), { identifier: { $type: "string" } }, "$identifier")
  ]);
  return { projects, packages, dependencies, vulnerabilities };
}

async function referentialIntegrity(db) {
  const [projects, packages, dependencies, vulnerabilities] = await Promise.all([
    db.collection("projects").find({}, { projection: { _id: 1 } }).toArray(),
    db.collection("packages").find({}, { projection: { _id: 1 } }).toArray(),
    db.collection("dependencies").find(
      {},
      { projection: { projectId: 1, sourcePackageId: 1, targetPackageId: 1 } }
    ).toArray(),
    db.collection("vulnerabilities").find({}, { projection: { packageId: 1 } }).toArray()
  ]);

  const projectIds = new Set(projects.map((project) => project._id.toHexString()));
  const packageIds = new Set(packages.map((pkg) => pkg._id.toHexString()));
  const memberships = new Set(dependencies.map((row) =>
    `${row.projectId?.toHexString?.() || ""}:${row.targetPackageId?.toHexString?.() || ""}`
  ));
  const invalid = {
    dependencyProjectReferences: 0,
    dependencyTargetPackageReferences: 0,
    dependencySourcePackageReferences: 0,
    dependencySourceMemberships: 0,
    vulnerabilityPackageReferences: 0
  };

  for (const row of dependencies) {
    const projectId = row.projectId?.toHexString?.() || "";
    const targetPackageId = row.targetPackageId?.toHexString?.() || "";
    const sourcePackageId = row.sourcePackageId?.toHexString?.() || "";
    if (!projectIds.has(projectId)) invalid.dependencyProjectReferences += 1;
    if (!packageIds.has(targetPackageId)) invalid.dependencyTargetPackageReferences += 1;
    if (row.sourcePackageId) {
      if (!packageIds.has(sourcePackageId)) invalid.dependencySourcePackageReferences += 1;
      if (!memberships.has(`${projectId}:${sourcePackageId}`)) invalid.dependencySourceMemberships += 1;
    }
  }
  for (const finding of vulnerabilities) {
    if (!packageIds.has(finding.packageId?.toHexString?.() || "")) {
      invalid.vulnerabilityPackageReferences += 1;
    }
  }

  return { ...invalid, passed: Object.values(invalid).every((count) => count === 0) };
}

async function seededRecordVerification(db, plan) {
  const results = {};
  let missingRecords = 0;
  let identityMismatches = 0;

  for (const collectionName of COLLECTIONS) {
    const expected = plan[collectionName];
    const fields = IDENTITY_FIELDS[collectionName];
    const actual = await db.collection(collectionName)
      .find({ _id: { $in: expected.map((record) => record._id) } })
      .toArray();
    const actualById = new Map(actual.map((record) => [record._id.toHexString(), record]));
    let missing = 0;
    let mismatched = 0;
    for (const record of expected) {
      const found = actualById.get(record._id.toHexString());
      if (!found) {
        missing += 1;
      } else if (!fields.every((field) => valuesMatch(found[field], record[field]))) {
        mismatched += 1;
      }
    }
    results[collectionName] = { expected: expected.length, present: actual.length, missing, identityMismatches: mismatched };
    missingRecords += missing;
    identityMismatches += mismatched;
  }

  for (const [collectionName, expected] of [["packages", plan.graphPackages], ["dependencies", plan.graphDependencies]]) {
    const fields = IDENTITY_FIELDS[collectionName];
    const actual = await db.collection(collectionName)
      .find({ _id: { $in: expected.map((record) => record._id) } })
      .toArray();
    const actualById = new Map(actual.map((record) => [record._id.toHexString(), record]));
    let missing = 0;
    let mismatched = 0;
    for (const record of expected) {
      const found = actualById.get(record._id.toHexString());
      if (!found) missing += 1;
      else if (!fields.every((field) => valuesMatch(found[field], record[field]))) mismatched += 1;
    }
    results[`graphEnrichment.${collectionName}`] = { expected: expected.length, present: actual.length, missing, identityMismatches: mismatched };
    missingRecords += missing;
    identityMismatches += mismatched;
  }

  return { collections: results, missingRecords, identityMismatches };
}

async function graphEnrichmentVerification(db, plan) {
  const [packageRecords, dependencyRecords] = await Promise.all([
    db.collection("packages").find({ _id: { $in: plan.graphPackages.map((record) => record._id) } }).toArray(),
    db.collection("dependencies").find({ _id: { $in: plan.graphDependencies.map((record) => record._id) } }).toArray()
  ]);
  const packageIds = new Set(packageRecords.map((record) => record._id.toHexString()));
  const dependenciesByProject = await Promise.all(plan.featuredProjects.map(async (project) => ({
    project,
    relationships: await db.collection("dependencies").find({ projectId: project._id }).toArray()
  })));

  const featuredProjects = dependenciesByProject.map(({ project, relationships }) => {
    const graphNodeIds = new Set();
    const transitiveChildren = new Map();
    const transitiveParents = new Set();
    const transitiveTargets = new Set();
    let directDependencies = 0;
    let transitiveDependencies = 0;
    for (const row of relationships) {
      const sourceId = row.sourcePackageId?.toHexString?.() || "";
      const targetId = row.targetPackageId?.toHexString?.() || "";
      if (targetId) graphNodeIds.add(targetId);
      if (sourceId) {
        graphNodeIds.add(sourceId);
        transitiveDependencies += 1;
        transitiveParents.add(sourceId);
        transitiveTargets.add(targetId);
        transitiveChildren.set(sourceId, (transitiveChildren.get(sourceId) || 0) + 1);
      } else {
        directDependencies += 1;
      }
    }
    const packageNodes = graphNodeIds.size;
    const dependencyEdges = relationships.length;
    const hasBranchingTransitivePath = [...transitiveChildren.values()].some((count) => count > 1) &&
      [...transitiveParents].some((parentId) => relationships.some((row) =>
        !row.sourcePackageId && row.targetPackageId?.toHexString?.() === parentId
      ));
    const hasMultiLevelPath = relationships.some((row) =>
      row.sourcePackageId && transitiveTargets.has(row.sourcePackageId.toHexString())
    );
    const hasAllGraphPackages = plan.graphPackages
      .filter((record) => plan.graphDependencies.some((edge) => edge.projectId.equals(project._id) &&
        (edge.targetPackageId.equals(record._id) || edge.sourcePackageId?.equals(record._id))))
      .every((record) => packageIds.has(record._id.toHexString()));
    const passed = packageNodes >= 5 && packageNodes <= 8 &&
      dependencyEdges >= 6 && dependencyEdges <= 12 &&
      directDependencies >= 2 && transitiveDependencies >= 2 &&
      hasBranchingTransitivePath && hasMultiLevelPath && hasAllGraphPackages;
    return {
      name: project.name,
      ecosystem: project.ecosystem,
      packageNodes,
      dependencyEdges,
      directDependencies,
      transitiveDependencies,
      hasBranchingTransitivePath,
      hasMultiLevelPath,
      hasAllGraphPackages,
      passed
    };
  });

  const missingPackages = plan.graphPackages.length - packageRecords.length;
  const missingDependencies = plan.graphDependencies.length - dependencyRecords.length;
  return {
    additionalPackages: { expected: plan.graphPackages.length, present: packageRecords.length, missing: missingPackages },
    additionalDependencies: { expected: plan.graphDependencies.length, present: dependencyRecords.length, missing: missingDependencies },
    featuredProjects,
    passed: missingPackages === 0 && missingDependencies === 0 && featuredProjects.every((project) => project.passed)
  };
}

function plusRecordCount(base, count) {
  return Object.fromEntries(COLLECTIONS.map((name) => [name, base[name] + count]));
}

async function createReport(db, plan, {
  operation,
  previousCounts,
  existingSeedCounts,
  existingGraphCounts,
  insertedRecords
}) {
  const finalCounts = await collectionCounts(db);
  const seededCounts = await seededRecordCounts(db, plan);
  const baseCounts = Object.fromEntries(COLLECTIONS.map((name) => [
    name,
    previousCounts[name] - existingSeedCounts[name]
  ]));
  const expectedFinalCounts = plusRecordCount(baseCounts, RECORDS_PER_COLLECTION);
  expectedFinalCounts.packages += plan.graphPackages.length - existingGraphCounts.packages;
  expectedFinalCounts.dependencies += plan.graphDependencies.length - existingGraphCounts.dependencies;
  const seededVerification = await seededRecordVerification(db, plan);
  const graphEnrichment = await graphEnrichmentVerification(db, plan);
  graphEnrichment.additionalPackages.inserted = insertedRecords.graphPackages;
  graphEnrichment.additionalDependencies.inserted = insertedRecords.graphDependencies;
  const referential = await referentialIntegrity(db);
  const duplicateGroups = await databaseDuplicateSummary(db);
  const duplicateSeedGroups = Object.fromEntries(COLLECTIONS.map((name) => [
    name,
    duplicateIdentityGroups(plan[name], IDENTITY_FIELDS[name])
  ]));
  const duplicateGraphSeedGroups = {
    packages: duplicateIdentityGroups(plan.graphPackages, IDENTITY_FIELDS.packages),
    dependencies: duplicateIdentityGroups(plan.graphDependencies, IDENTITY_FIELDS.dependencies)
  };
  const finalCountsMatch = COLLECTIONS.every((name) => finalCounts[name] === expectedFinalCounts[name]);
  const allSeedRecordsPresent = COLLECTIONS.every((name) => seededCounts[name] === RECORDS_PER_COLLECTION);
  const noDuplicateGroups = Object.values(duplicateGroups).every((count) => count === 0) &&
    Object.values(duplicateSeedGroups).every((count) => count === 0) &&
    Object.values(duplicateGraphSeedGroups).every((count) => count === 0);
  const passed = finalCountsMatch &&
    allSeedRecordsPresent &&
    seededVerification.missingRecords === 0 &&
    seededVerification.identityMismatches === 0 &&
    graphEnrichment.passed &&
    referential.passed &&
    noDuplicateGroups;

  return {
    operation,
    target: "local MongoDB only",
    database: db.databaseName,
    previousCounts,
    insertedRecords,
    finalCounts,
    expectedFinalCounts,
    seededRecords: seededCounts,
    graphEnrichment,
    referentialIntegrity: referential,
    duplicateDetection: {
      existingDatabaseDuplicateGroups: duplicateGroups,
      duplicateNaturalKeyGroupsInSeedBatch: duplicateSeedGroups,
      duplicateNaturalKeyGroupsInGraphEnrichment: duplicateGraphSeedGroups,
      passed: noDuplicateGroups
    },
    failedInserts: 0,
    passed
  };
}

function localConnectionSettings() {
  if (String(process.env.NODE_ENV || "").toLowerCase() === "production") {
    throw new Error("Refusing to run the bulk seeder with NODE_ENV=production.");
  }

  const uri = String(process.env.MONGODB_URI || LOCAL_MONGODB_URI).trim();
  const authority = uri.match(/^mongodb:\/\/(?:[^/?#@]+@)?([^/?#]+)/i)?.[1];
  const hosts = authority?.split(",").map((entry) => {
    const hostPort = entry.trim();
    if (hostPort.startsWith("[")) {
      const closingBracket = hostPort.indexOf("]");
      return closingBracket > 0 ? hostPort.slice(1, closingBracket).toLowerCase() : "";
    }
    const lastColon = hostPort.lastIndexOf(":");
    return (lastColon >= 0 ? hostPort.slice(0, lastColon) : hostPort).toLowerCase();
  });
  const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);

  if (!hosts?.length || hosts.some((host) => !localHosts.has(host))) {
    throw new Error("Refusing a non-local MongoDB URI. The bulk seeder only permits localhost, 127.0.0.1, or ::1.");
  }

  return {
    uri,
    databaseName: String(process.env.DB_NAME || "depgraph").trim() || "depgraph"
  };
}

async function main() {
  const args = process.argv.slice(2);
  const verifyOnly = args.includes("--verify");
  if (args.some((argument) => argument !== "--verify")) {
    throw new Error("Supported usage: npm run seed [-- --verify].");
  }

  let phase = "local target validation";
  let client;
  try {
    const settings = localConnectionSettings();
    phase = "local MongoDB connection";
    client = new MongoClient(settings.uri, {
      appName: "DepGraph local bulk seeder",
      serverSelectionTimeoutMS: 5000
    });
    await client.connect();
    const db = client.db(settings.databaseName);
    phase = "building deterministic seed plan";
    const plan = await buildSeedPlan(db);
    phase = "reading previous counts";
    const previousCounts = await collectionCounts(db);
    const existingSeedCounts = await seededRecordCounts(db, plan);
    const existingGraphCounts = await graphRecordCounts(db, plan);
    const insertedRecords = {
      ...Object.fromEntries(COLLECTIONS.map((name) => [name, 0])),
      graphPackages: 0,
      graphDependencies: 0
    };

    if (!verifyOnly) {
      phase = "preflight checks";
      await preflightSeedPlan(db, plan);

      for (const collectionName of COLLECTIONS) {
        phase = `bulkWrite ${collectionName}`;
        insertedRecords[collectionName] = await upsertSeedBatch(db, collectionName, plan[collectionName]);
        console.info(`${collectionName}: inserted ${insertedRecords[collectionName]}; existing deterministic seed rows preserved.`);
      }

      phase = "bulkWrite graph enrichment packages";
      insertedRecords.graphPackages = await upsertSeedBatch(db, "packages", plan.graphPackages);
      console.info(`graph enrichment packages: inserted ${insertedRecords.graphPackages}; existing deterministic rows preserved.`);

      phase = "bulkWrite graph enrichment dependencies";
      insertedRecords.graphDependencies = await upsertSeedBatch(db, "dependencies", plan.graphDependencies);
      console.info(`graph enrichment dependencies: inserted ${insertedRecords.graphDependencies}; existing deterministic rows preserved.`);
    }

    phase = "post-seed verification";
    const report = await createReport(db, plan, {
      operation: verifyOnly ? "verify-only" : "seed",
      previousCounts,
      existingSeedCounts,
      existingGraphCounts,
      insertedRecords
    });
    console.info(JSON.stringify(report, null, 2));
    if (!report.passed) process.exitCode = 1;
  } catch (error) {
    const writeErrors = error.writeErrors?.length || error.result?.getWriteErrors?.().length || 0;
    const failedInserts = phase.startsWith("bulkWrite") ? Math.max(1, writeErrors) : writeErrors;
    console.error(JSON.stringify({
      operation: verifyOnlyArgument(process.argv) ? "verify-only" : "seed",
      target: "local MongoDB only",
      failedDuring: phase,
      failedInserts,
      error: error.name || "Error",
      errorCode: error.code || null,
      note: "No existing record is intentionally updated or deleted. Ordered deterministic batches are safe to rerun after correcting the issue."
    }, null, 2));
    process.exitCode = 1;
  } finally {
    if (client) await client.close().catch(() => {});
  }
}

function verifyOnlyArgument(args) {
  return args.includes("--verify");
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  await main();
}
