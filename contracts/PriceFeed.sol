// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title PriceFeed — oracle harga wHSK dalam mUSDT untuk Thesis
/// @notice Hanya owner (wallet bot market-maker) yang boleh update harga.
/// @dev Harga disimpan sebagai mUSDT per 1 wHSK, diskala 1e18.
///      Contoh: harga $0,08 -> price = 0,08 * 1e18 = 80000000000000000.
contract PriceFeed {
    address public owner;
    uint256 public price; // mUSDT per wHSK, skala 1e18
    uint256 public updatedAt;

    event PriceUpdated(uint256 indexed price, uint256 indexed updatedAt, address indexed updater);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    constructor(address _owner, uint256 _initialPrice) {
        require(_owner != address(0), "zero owner");
        owner = _owner;
        price = _initialPrice;
        updatedAt = block.timestamp;
        emit PriceUpdated(_initialPrice, block.timestamp, msg.sender);
    }

    /// @notice Update harga oracle (hanya owner/bot).
    function updatePrice(uint256 _price) external onlyOwner {
        require(_price > 0, "zero price");
        price = _price;
        updatedAt = block.timestamp;
        emit PriceUpdated(_price, block.timestamp, msg.sender);
    }

    function getPrice() external view returns (uint256 _price, uint256 _updatedAt) {
        return (price, updatedAt);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero owner");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }
}
