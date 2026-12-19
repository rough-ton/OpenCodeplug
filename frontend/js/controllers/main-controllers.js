// OpenCodeplug Main Controllers

angular.module('openCodeplugApp')

// Dashboard Controller
.controller('DashboardCtrl', ['$scope', function($scope) {
  $scope.statistics = {
    channels: 521,
    contacts: 301767,
    comments: 432,
    feeds: 129
  };

  $scope.progressData = [
    { label: 'Consulting', value: 60, color: 'primary' },
    { label: 'Online tutorials', value: 35, color: 'info' },
    { label: 'EDU management', value: 25, color: 'warning' }
  ];
}])

// Channel Controller
.controller('ChannelCtrl', ['$scope', function($scope) {
  $scope.channel = {
    number: '',
    name: '',
    frequency: '',
    power: 'High',
    type: 'Analog',
    ctcss: 'None'
  };

  $scope.channels = [
    { number: '001', name: 'Repeater 1', frequency: '147.500', power: 'High', type: 'Analog' },
    { number: '002', name: 'Simplex', frequency: '146.520', power: 'Medium', type: 'Analog' }
  ];

  $scope.saveChannel = function() {
    // Save channel logic here
    console.log('Saving channel:', $scope.channel);
  };

  $scope.editChannel = function(channel) {
    $scope.channel = angular.copy(channel);
  };

  $scope.deleteChannel = function(index) {
    $scope.channels.splice(index, 1);
  };
}])

// Zone Controller
.controller('ZoneCtrl', ['$scope', function($scope) {
  $scope.zone = {
    name: '',
    description: ''
  };

  $scope.zones = [
    { name: 'Home Zone', description: 'Local repeaters and simplex', channels: 5 },
    { name: 'Work Zone', description: 'Business frequencies', channels: 3 }
  ];

  $scope.availableChannels = [
    { id: 1, name: '001 - Repeater 1' },
    { id: 2, name: '002 - Simplex' },
    { id: 3, name: '003 - Emergency' },
    { id: 4, name: '004 - Local Net' },
    { id: 5, name: '005 - Travel' }
  ];

  $scope.zoneChannels = [
    { id: 1, name: '001 - Repeater 1' },
    { id: 3, name: '003 - Emergency' }
  ];

  $scope.saveZone = function() {
    console.log('Saving zone:', $scope.zone);
  };

  $scope.editZone = function(zone) {
    $scope.zone = angular.copy(zone);
  };

  $scope.deleteZone = function(index) {
    $scope.zones.splice(index, 1);
  };
}])

// Contacts Controller
.controller('ContactsCtrl', ['$scope', function($scope) {
  $scope.contact = {
    name: '',
    dmrId: '',
    callType: 'Private Call'
  };

  $scope.contacts = [
    { name: 'North America', dmrId: '3', callType: 'Group Call', country: 'North America' },
    { name: 'Worldwide', dmrId: '91', callType: 'Group Call', country: 'Worldwide' },
    { name: 'USA Nationwide', dmrId: '3100', callType: 'Group Call', country: 'United States' },
    { name: 'California', dmrId: '3106', callType: 'Group Call', country: 'United States' }
  ];

  $scope.totalContacts = 301767;
  $scope.searchQuery = '';

  $scope.addContact = function() {
    if ($scope.contact.name && $scope.contact.dmrId) {
      $scope.contacts.push(angular.copy($scope.contact));
      $scope.contact = { name: '', dmrId: '', callType: 'Private Call' };
    }
  };

  $scope.editContact = function(contact) {
    $scope.contact = angular.copy(contact);
  };

  $scope.deleteContact = function(index) {
    $scope.contacts.splice(index, 1);
  };

  $scope.importCsv = function() {
    console.log('Importing CSV contacts');
  };

  $scope.exportCsv = function() {
    console.log('Exporting CSV contacts');
  };
}])

// Placeholder controllers for other sections
.controller('ScanListCtrl', ['$scope', function($scope) {
  $scope.message = 'Scan List configuration coming soon';
}])

.controller('RoamingChannelCtrl', ['$scope', function($scope) {
  $scope.message = 'Roaming Channel configuration coming soon';
}])

.controller('RoamingZoneCtrl', ['$scope', function($scope) {
  $scope.message = 'Roaming Zone configuration coming soon';
}])

.controller('FmCtrl', ['$scope', function($scope) {
  $scope.message = 'FM configuration coming soon';
}])

.controller('DeviceInfoCtrl', ['$scope', function($scope) {
  $scope.message = 'Device Information coming soon';
}])

.controller('OptionalSettingsCtrl', ['$scope', function($scope) {
  $scope.message = 'Optional Settings coming soon';
}])

.controller('AlarmSettingsCtrl', ['$scope', function($scope) {
  $scope.message = 'Alarm Settings coming soon';
}])

.controller('LocalInfoCtrl', ['$scope', function($scope) {
  $scope.message = 'Local Information coming soon';
}])

.controller('HotKeyCtrl', ['$scope', function($scope) {
  $scope.message = 'Hot Key configuration coming soon';
}])

.controller('AprsCtrl', ['$scope', function($scope) {
  $scope.message = 'APRS configuration coming soon';
}])

.controller('GpsRoamingCtrl', ['$scope', function($scope) {
  $scope.message = 'GPS Roaming configuration coming soon';
}])

// Digital Controllers
.controller('MasterIdCtrl', ['$scope', function($scope) {
  $scope.message = 'Master ID configuration coming soon';
}])

.controller('RadioIdListCtrl', ['$scope', function($scope) {
  $scope.message = 'Radio ID List configuration coming soon';
}])

.controller('PrefabSmsCtrl', ['$scope', function($scope) {
  $scope.message = 'Prefabricated SMS configuration coming soon';
}])

.controller('RxGroupListCtrl', ['$scope', function($scope) {
  $scope.message = 'Receive Group Call List configuration coming soon';
}])

.controller('EncryptionCtrl', ['$scope', function($scope) {
  $scope.message = 'Encryption configuration coming soon';
}])

.controller('DigitalContactsCtrl', ['$scope', function($scope) {
  $scope.message = 'Digital Contact List configuration coming soon';
}])

.controller('FriendsListCtrl', ['$scope', function($scope) {
  $scope.message = 'Friends List configuration coming soon';
}])

.controller('TalkAliasCtrl', ['$scope', function($scope) {
  $scope.message = 'Talk Alias Settings configuration coming soon';
}])

// Analog Controllers
.controller('AnalogContactsCtrl', ['$scope', function($scope) {
  $scope.message = 'Analog Address Book configuration coming soon';
}])

.controller('FiveToneCtrl', ['$scope', function($scope) {
  $scope.message = '5Tone Setting configuration coming soon';
}])

.controller('TwoToneCtrl', ['$scope', function($scope) {
  $scope.message = '2Tone Setting configuration coming soon';
}])

.controller('DtmfCtrl', ['$scope', function($scope) {
  $scope.message = 'DTMF Setting configuration coming soon';
}])

// Keep existing FlotChartDemoCtrl for dashboard charts
.controller('FlotChartDemoCtrl', ['$scope', function($scope) {
  // Chart demo controller - can be enhanced later
}]);