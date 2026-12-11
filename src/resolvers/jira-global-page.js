import Resolver from '@forge/resolver';
import {
  getSampleProjectStatus,
  loadSampleProject,
  removeSampleProject,
} from '../services/seeder';

const resolver = new Resolver();

resolver.define('getSampleProjectStatus', async () => getSampleProjectStatus());
resolver.define('loadSampleProject', async () => loadSampleProject());
resolver.define('removeSampleProject', async () => removeSampleProject());

export const handler = resolver.getDefinitions();
