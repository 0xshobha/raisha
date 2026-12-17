export async function checkGate(
  project: string | undefined,
  revision: string,
  branch = 'main',
  fetcher: typeof fetch = fetch,
): Promise<{ state: 'passed' | 'failed' | 'pending'; reason: string; url?: string; analysisId?: string }> {
  if (!project) {
    return { state: 'pending', reason: 'No SonarQube project connected' };
  }
  if (!revision || !/^[0-9a-f]{40}$/.test(revision)) {
    return { state: 'failed', reason: 'Invalid revision hash format' };
  }

  const searchUrl = `https://sonarcloud.io/api/project_analyses/search?project=${encodeURIComponent(project)}&branch=${encodeURIComponent(branch)}&ps=1`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const searchRes = await fetcher(searchUrl, {
      signal: controller.signal,
      redirect: 'error',
      headers: process.env.SONAR_TOKEN ? { Authorization: `Bearer ${process.env.SONAR_TOKEN}` } : undefined,
    });

    if (!searchRes.ok) {
      return {
        state: 'pending',
        reason: `SonarCloud analysis search failed with status ${searchRes.status}`,
      };
    }

    const searchData = (await searchRes.json()) as {
      analyses?: Array<{ revision?: string; key?: string; date?: string }>;
    };
    const analyses = searchData?.analyses;
    if (!analyses || !Array.isArray(analyses) || analyses.length === 0) {
      return { state: 'pending', reason: 'No analysis found for project and branch' };
    }

    const latest = analyses[0];
    if (!latest || latest.revision !== revision) {
      return { state: 'pending', reason: 'Latest analysis revision does not match expected revision' };
    }

    const analysisId = latest.key;
    if (!analysisId || typeof analysisId !== 'string') {
      return { state: 'failed', reason: 'Analysis record missing key/analysisId' };
    }

    const statusUrl = `https://sonarcloud.io/api/qualitygates/project_status?analysisId=${encodeURIComponent(analysisId)}`;
    const statusRes = await fetcher(statusUrl, {
      signal: controller.signal,
      redirect: 'error',
      headers: process.env.SONAR_TOKEN ? { Authorization: `Bearer ${process.env.SONAR_TOKEN}` } : undefined,
    });

    if (!statusRes.ok) {
      return {
        state: 'pending',
        reason: `SonarCloud quality gate status failed with status ${statusRes.status}`,
      };
    }

    const statusData = (await statusRes.json()) as {
      projectStatus?: { status?: string; conditions?: unknown[] };
    };
    const pStatus = statusData?.projectStatus;
    if (!pStatus || typeof pStatus.status !== 'string') {
      return { state: 'failed', reason: 'Invalid quality gate status response' };
    }

    const dashboardUrl = `https://sonarcloud.io/dashboard?id=${encodeURIComponent(project)}&branch=${encodeURIComponent(branch)}`;

    const statusUpper = pStatus.status;
    if (statusUpper === 'OK') {
      return { state: 'passed', reason: 'Quality gate passed', url: dashboardUrl, analysisId };
    } else if (statusUpper === 'ERROR' || statusUpper === 'WARN' || statusUpper === 'FAILED') {
      return {
        state: 'failed',
        reason: `Quality gate status: ${pStatus.status}`,
        url: dashboardUrl,
        analysisId,
      };
    } else {
      return {
        state: 'pending',
        reason: `Quality gate status pending or unknown: ${pStatus.status}`,
        url: dashboardUrl,
        analysisId,
      };
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { state: 'pending', reason: 'SonarQube request timed out' };
    }
    return { state: 'pending', reason: 'SonarQube is unreachable' };
  } finally {
    clearTimeout(timeoutId);
  }
}
