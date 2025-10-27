# Confidential On-Chain Blackjack (21 Points)

Confidential On-Chain Blackjack (21 Points) is an innovative card game that leverages **Zama's Fully Homomorphic Encryption technology** to enhance player privacy and security. In this unique implementation of the classic game, players' hand totals remain confidential, ensuring that only they can access their scores while preventing the dealer from exploiting any strategic advantages based on visible player information. 

## Problem Statement

In traditional online gambling, players are often at a disadvantage due to potential visibility of their hand totals to the dealer. This transparency allows the dealer to tailor their strategies, undermining the fairness of the game. The challenge is to create a secure playing environment where players can fully enjoy the game without fear of manipulation or unfair advantage arising from exposed information.

## The FHE Solution

Our project implements **Fully Homomorphic Encryption (FHE)** using Zama's open-source libraries, enabling secure computations on encrypted data. This means that calculations regarding the player's hand total can occur without revealing the information itself. Through this approach, we ensure that:

- The player’s hand points are encrypted (FHE encryption).
- When a player decides to hit, their total hand points update homomorphically (without revealing values).
- The smart contract can determine if a player has busted while keeping the total hidden until the end of the game.

By harnessing libraries like **Concrete** and **TFHE-rs**, we maintain high security and performance, allowing for engaging gameplay without compromising confidentiality.

## Key Features

- 🎴 **Player Hand Encryption**: Each player’s hand is securely encrypted, allowing for true privacy.
- 🔄 **Homomorphic Update**: Players’ hand totals can be updated without revealing the data.
- 💥 **Bust Detection**: The smart contract can homomorphically assess whether the player has exceeded the limit (busted).
- 🛑 **Decryption After Stand**: The final hand total is only decrypted once the player decides to stand, ensuring total confidentiality until the last moment.
- 🎰 **Classic Casino Style**: Designed to reflect the ambiance of a typical casino, complete with a green felt aesthetic.

## Technology Stack

- **Zama SDK**: Implementing Fully Homomorphic Encryption for confidential computations.
- **Solidity**: Smart contracts development language.
- **Node.js**: Runtime environment for server-side development.
- **Hardhat**: For compiling and deploying smart contracts.
- **Ethereum**: Blockchain network for decentralized application deployment.

## Directory Structure

Here is the directory structure of the project:

```
Blackjack_Cipher/
│
├── contracts/
│   └── Blackjack_Cipher.sol
│
├── scripts/
│   └── deploy.js
│
├── test/
│   ├── Blackjack_Cipher.test.js
│   └── utils.js
│
├── package.json
│
└── README.md
```

## Installation Guide

Before running the project, ensure you have the following dependencies installed:

1. **Node.js** (version 14.x or later) - For running JavaScript code.
2. **Hardhat** - A development environment for Ethereum software.

To set up the project:

1. Navigate to the project directory using your terminal.
2. Run the following command to install the necessary dependencies:

   ```bash
   npm install
   ```

This command will also fetch the required Zama FHE libraries for secure computation.

## Build & Run Guide

To compile the smart contracts and run the game, follow these steps:

1. Compile the smart contracts:

   ```bash
   npx hardhat compile
   ```

2. Deploy the smart contracts to your local blockchain (using Hardhat):

   ```bash
   npx hardhat run scripts/deploy.js --network localhost
   ```

3. Run tests to ensure everything is functioning correctly:

   ```bash
   npx hardhat test
   ```

4. You can then start interacting with the game through the front-end or scripts you create based on the deployed contract.

## Code Example

To give you a glimpse of how the smart contract handles encryption and updates, here's a snippet demonstrating how the player can hit and update their hand total securely:

```solidity
// Blackjack_Cipher.sol

pragma solidity ^0.8.0;

import "./ZamaFHELib.sol"; // Hypothetical import from Zama's capability

contract Blackjack_Cipher {

    mapping(address => string) public playerHands; // Store player hands

    function hit(address player, string memory newCardEncrypted) public {
        // Update the player's hand homomorphically
        playerHands[player] = ZamaFHELib.updateHand(playerHands[player], newCardEncrypted);
    }

    function checkBust(address player) public view returns (bool) {
        // Check if the player's hand is bust homomorphically
        return ZamaFHELib.isBust(playerHands[player]);
    }

    // Additional game logic...
}
```

## Acknowledgements

**Powered by Zama:** We extend our gratitude to the Zama team for their pioneering work in the field of confidential computing and for providing the open-source tools that make secure blockchain applications possible. Your commitment to advancing private and secure digital interactions fuels innovation in the gaming industry.

Enjoy your game, and may the odds be ever in your favor! 🃏
