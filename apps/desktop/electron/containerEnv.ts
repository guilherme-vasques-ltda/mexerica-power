// Projection of a container's `env` / `envFrom` into the flat shape the
// renderer tables draw. Shared by the editable workload env table
// (`spec.template.spec.containers[]`) and the read-only Pod overview table
// (`spec.containers[]`), so both describe every `EnvVar` shape alike.
//
// Secrets: a `secretKeyRef` is reported as a *reference* (Secret name + key) —
// the Secret is never read, so no secret material flows through here. A plain
// `value` is passed through verbatim; those literals are already visible in
// the YAML tab.
import type {
  DeploymentEnvContainer,
  DeploymentEnvContainerType,
  DeploymentEnvEntry,
  DeploymentEnvFromEntry,
} from '../shared/types/k8s-core.ts'
import type * as k8s from '@kubernetes/client-node'

const NO_REFERENCE = {
  value: null,
  optional: null,
  refName: null,
  key: null,
  apiVersion: null,
  fieldPath: null,
  containerName: null,
  resource: null,
  divisor: null,
  volumeName: null,
  path: null,
}

export function deploymentEnvEntry(env: k8s.V1EnvVar): DeploymentEnvEntry {
  const valueFrom = env.valueFrom

  if (!valueFrom) {
    return {
      ...NO_REFERENCE,
      name: env.name,
      value: env.value ?? '',
      source: 'value',
      sourceLabel: 'Value',
    }
  }
  if (valueFrom.configMapKeyRef) {
    const ref = valueFrom.configMapKeyRef

    return {
      ...NO_REFERENCE,
      name: env.name,
      source: 'configMapKeyRef',
      sourceLabel: `ConfigMap ${ref.name ?? '-'}/${ref.key}`,
      optional: ref.optional ?? null,
      refName: ref.name ?? null,
      key: ref.key ?? null,
    }
  }
  if (valueFrom.secretKeyRef) {
    const ref = valueFrom.secretKeyRef

    return {
      ...NO_REFERENCE,
      name: env.name,
      source: 'secretKeyRef',
      sourceLabel: `Secret ${ref.name ?? '-'}/${ref.key}`,
      optional: ref.optional ?? null,
      refName: ref.name ?? null,
      key: ref.key ?? null,
    }
  }
  if (valueFrom.fieldRef) {
    return {
      ...NO_REFERENCE,
      name: env.name,
      source: 'fieldRef',
      sourceLabel: `Field ${valueFrom.fieldRef.fieldPath}`,
      apiVersion: valueFrom.fieldRef.apiVersion ?? null,
      fieldPath: valueFrom.fieldRef.fieldPath ?? null,
    }
  }
  if (valueFrom.resourceFieldRef) {
    const ref = valueFrom.resourceFieldRef

    return {
      ...NO_REFERENCE,
      name: env.name,
      source: 'resourceFieldRef',
      sourceLabel: `Resource ${ref.resource}`,
      containerName: ref.containerName ?? null,
      resource: ref.resource ?? null,
      divisor: ref.divisor?.toString() ?? null,
    }
  }
  if (valueFrom.fileKeyRef) {
    const ref = valueFrom.fileKeyRef

    return {
      ...NO_REFERENCE,
      name: env.name,
      source: 'fileKeyRef',
      sourceLabel: `File ${ref.volumeName}/${ref.path}:${ref.key}`,
      optional: ref.optional ?? null,
      key: ref.key ?? null,
      volumeName: ref.volumeName ?? null,
      path: ref.path ?? null,
    }
  }

  return {
    ...NO_REFERENCE,
    name: env.name,
    source: 'unknown',
    sourceLabel: 'Reference',
  }
}

export function deploymentEnvFromEntry(envFrom: k8s.V1EnvFromSource): DeploymentEnvFromEntry {
  if (envFrom.configMapRef) {
    return {
      source: 'configMapRef',
      name: envFrom.configMapRef.name ?? null,
      prefix: envFrom.prefix ?? null,
      optional: envFrom.configMapRef.optional ?? null,
    }
  }
  if (envFrom.secretRef) {
    return {
      source: 'secretRef',
      name: envFrom.secretRef.name ?? null,
      prefix: envFrom.prefix ?? null,
      optional: envFrom.secretRef.optional ?? null,
    }
  }

  return {
    source: 'unknown',
    name: null,
    prefix: envFrom.prefix ?? null,
    optional: null,
  }
}

export function deploymentEnvContainer(
  type: DeploymentEnvContainerType,
  container: k8s.V1Container,
): DeploymentEnvContainer {
  return {
    type,
    name: container.name,
    image: container.image ?? null,
    ...containerEnvProjection(container),
  }
}

/**
 * The `env` / `envFrom` half of a container projection, for callers that
 * already carry their own container shape (the Pod overview's ContainerDetail).
 */
export function containerEnvProjection(container: k8s.V1Container): {
  env: DeploymentEnvEntry[]
  envFrom: DeploymentEnvFromEntry[]
} {
  return {
    env: (container.env ?? []).map(deploymentEnvEntry),
    envFrom: (container.envFrom ?? []).map(deploymentEnvFromEntry),
  }
}
