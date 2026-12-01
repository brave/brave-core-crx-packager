/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

// Example usage:
// pnpm package-tor-client -- --binary "/Applications/Google\\ Chrome\\ Canary.app/Contents/MacOS/Google\\ Chrome\\ Canary" --keys-directory path/to/key/dir

import crypto from 'crypto'
import { execSync } from 'child_process'
import fs from 'fs'
import { mkdirp } from 'mkdirp'
import path from 'path'
import util from '../lib/util.js'
import { getPackagingArgs, packageComponent } from './packageComponent.js'

// Downloads the current (platform-specific) Tor client from S3
const downloadTorClient = (platform) => {
  const torPath = path.join('build', 'tor-client-updater', 'downloads')
  const torS3Prefix = process.env.S3_DEMO_TOR_PREFIX

  const torVersion = '0.4.9.17'
  const braveVersion = '0'
  const exeSuffix = platform === 'win32' ? '.exe' : ''
  const torFilename = `tor-${torVersion}-${platform}-brave-${braveVersion}`
  const torURL = torS3Prefix + torFilename + exeSuffix

  let sha512Tor = ''

  switch (platform) {
    case 'darwin':
      sha512Tor = '8201852ea0844ff26284038922bdff54f7db52e348fbbfa5b0ea69933e7d3d517d00dd595463d0743f60a46e433deb1660539d3a022fa883a64db6a125183802'
      break
    case 'linux':
      sha512Tor = 'ebf872d3e56da1df96b7b2e65b9e3398acc1fa65fa2ac7870f22bdd44a1203d907564c75083ca9d81eb93924c169ebbbbb9dff62d5bc50c7b0dcdc2f59437c69'
      break
    case 'linux-arm64':
      sha512Tor = 'aaf2c09f7d2543fd1896ba276f7cb97a620814efffb7b2686954f611071f5fda86efd52467f54433defaaaa7ee9076a3e225fcdad0d86a483809c45660126edf'
      break
    case 'win32':
      sha512Tor = 'e8e86857b54fd40e9185205853c6b5d958c741fa98738d90f23ecd3f66777c5d12cc9dfda9f543a886ee3b182a0de9ff6c64954676b2b8a570c61d0e9dcd6368'
      break
    default:
      throw new Error('Tor client download failed; unrecognized platform: ' + platform)
  }

  mkdirp.sync(torPath)

  const torClient = path.join(torPath, torFilename)
  const cmd = 'aws s3 cp ' + torURL + ' ' + torClient

  // Download the client
  execSync(cmd)

  // Verify the checksum
  if (!verifyChecksum(torClient, sha512Tor)) {
    console.error(`Tor client checksum verification failed on ${platform}`)
    process.exit(1)
  }

  // Make it executable
  fs.chmodSync(torClient, 0o755)

  return torClient
}

// Does a hash comparison on a file against a given hash
const verifyChecksum = (file, hash) => {
  const filecontent = fs.readFileSync(file)
  const computedHash = crypto.createHash('sha512').update(filecontent).digest('hex')
  console.log(`${file} has hash ${computedHash}`)
  return hash === computedHash
}

const getOriginalManifest = (platform) => {
  return path.join('manifests', 'tor-client-updater', `tor-client-updater-${platform}-manifest.json`)
}

class TorClient {
  constructor (platform) {
    this.platform = platform
    const originalManifest = getOriginalManifest(this.platform)
    const parsedManifest = util.parseManifest(originalManifest)
    this.componentId = util.getIDFromBase64PublicKey(parsedManifest.key)

    this.stagingDir = path.join('build', 'tor-client-updater', this.platform)
    this.crxFile = path.join('build', 'tor-client-updater', `tor-client-updater-${this.platform}.crx`)
  }

  privateKeyFromDir (keyDir) {
    return path.join(keyDir, `tor-client-updater-${this.platform}.pem`)
  }

  async stageFiles (version, outputDir) {
    const torClient = downloadTorClient(this.platform)
    const files = [
      { path: getOriginalManifest(this.platform), outputName: 'manifest.json' },
      { path: torClient },
      { path: path.join('resources', 'tor', 'torrc'), outputName: 'tor-torrc' }
    ]
    util.stageFiles(files, version, outputDir)
  }
}

const platforms = ['darwin', 'linux', 'linux-arm64', 'win32']

const args = getPackagingArgs()
Promise.all(platforms.map(platform => packageComponent(args, new TorClient(platform))))
